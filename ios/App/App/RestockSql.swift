// 0.15.1: the app's database, in the system's own SQLite (nothing added to the app for it).
//
// - The files are the same ones the app kept before (Application Support/Restock: restock.sqlite and
//   the price history's file): a SQLite file is a SQLite file, so they open as they are. Before the
//   first open this way, a copy of each is kept beside it (src/ios/nativeDb.ts asks for it).
// - One connection per file, used one call at a time on its own queue, off the main thread.
// - sqlBatch is one transaction. sqlRun with BEGIN, COMMIT or ROLLBACK is how the sync engine holds
//   the database for a while (the app's side makes sure nothing else is written meanwhile).
// - Written with WAL, so a change is on the disk once its call answers, and a cut-off write is rolled
//   back the next time the file opens.
// - 0.15.2: and a second connection per file, read-only, on a queue of its own (sqlRead). WAL lets it
//   read while the first one writes, so the screens don't wait behind a price check's saves or the
//   sync engine holding the file. It sees what was saved before each read started (nativeDb.ts makes
//   a read wait for the app's own writes asked before it).

import Capacitor
import Foundation
import SQLite3

private let SQLITE_TRANSIENT = unsafeBitCast(-1, to: sqlite3_destructor_type.self)

enum RestockSql {
    static let queue = DispatchQueue(label: "org.plentysoftware.restock.sql")
    /// Open files, by name (only touched on `queue`).
    static var open: [String: OpaquePointer] = [:]
    /// 0.15.2: the read-only connections, and their queue (only touched on `readQueue`).
    static let readQueue = DispatchQueue(label: "org.plentysoftware.restock.sql.read")
    static var readers: [String: OpaquePointer] = [:]

    struct Failure: Error, LocalizedError {
        let message: String
        var errorDescription: String? { message }
    }

    static func connection(_ name: String) throws -> OpaquePointer {
        if let db = open[name] { return db }
        let url = try RestockStore.file(name)
        var db: OpaquePointer?
        let flags = SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE | SQLITE_OPEN_FULLMUTEX
        guard sqlite3_open_v2(url.path, &db, flags, nil) == SQLITE_OK, let ok = db else {
            let why = db.map { String(cString: sqlite3_errmsg($0)) } ?? "can't open"
            if let d = db { sqlite3_close(d) }
            throw Failure(message: "Couldn't open \(name): \(why)")
        }
        sqlite3_busy_timeout(ok, 5000)
        try exec(ok, "PRAGMA journal_mode = WAL")
        try exec(ok, "PRAGMA synchronous = NORMAL")
        try exec(ok, "PRAGMA foreign_keys = ON")
        open[name] = ok
        return ok
    }

    /// The read-only connection for a file, once the file is there (nil before: then reads go the
    /// writing connection's way, which makes the file).
    static func reader(_ name: String) -> OpaquePointer? {
        if let db = readers[name] { return db }
        guard let url = try? RestockStore.file(name), FileManager.default.fileExists(atPath: url.path) else { return nil }
        var db: OpaquePointer?
        let flags = SQLITE_OPEN_READONLY | SQLITE_OPEN_FULLMUTEX
        guard sqlite3_open_v2(url.path, &db, flags, nil) == SQLITE_OK, let ok = db else {
            if let d = db { sqlite3_close(d) }
            return nil
        }
        sqlite3_busy_timeout(ok, 5000)
        readers[name] = ok
        return ok
    }

    static func exec(_ db: OpaquePointer, _ sql: String) throws {
        var err: UnsafeMutablePointer<CChar>?
        if sqlite3_exec(db, sql, nil, nil, &err) != SQLITE_OK {
            let message = err.map { String(cString: $0) } ?? "failed"
            sqlite3_free(err)
            throw Failure(message: message)
        }
    }

    static func prepare(_ db: OpaquePointer, _ sql: String, _ values: [Any]) throws -> OpaquePointer {
        var st: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &st, nil) == SQLITE_OK, let ok = st else {
            throw Failure(message: String(cString: sqlite3_errmsg(db)))
        }
        for (i, v) in values.enumerated() {
            let at = Int32(i + 1)
            switch v {
            case is NSNull:
                sqlite3_bind_null(ok, at)
            case let n as NSNumber:
                if CFGetTypeID(n) == CFBooleanGetTypeID() {
                    sqlite3_bind_int64(ok, at, n.boolValue ? 1 : 0)
                } else if CFNumberIsFloatType(n) {
                    let d = n.doubleValue
                    // A whole number sent as a double (JavaScript has one kind of number) is stored as an integer, as on Android.
                    if d.rounded() == d && abs(d) < 9_007_199_254_740_992 { sqlite3_bind_int64(ok, at, Int64(d)) } else { sqlite3_bind_double(ok, at, d) }
                } else {
                    sqlite3_bind_int64(ok, at, n.int64Value)
                }
            case let s as String:
                sqlite3_bind_text(ok, at, s, -1, SQLITE_TRANSIENT)
            default:
                sqlite3_bind_text(ok, at, String(describing: v), -1, SQLITE_TRANSIENT)
            }
        }
        return ok
    }

    static func rows(_ db: OpaquePointer, _ sql: String, _ values: [Any]) throws -> [[String: Any]] {
        let st = try prepare(db, sql, values)
        defer { sqlite3_finalize(st) }
        var out: [[String: Any]] = []
        let n = sqlite3_column_count(st)
        while true {
            let r = sqlite3_step(st)
            if r == SQLITE_DONE { break }
            guard r == SQLITE_ROW else { throw Failure(message: String(cString: sqlite3_errmsg(db))) }
            var row: [String: Any] = [:]
            for i in 0..<n {
                let name = sqlite3_column_name(st, i).map { String(cString: $0) } ?? "column\(i)"
                switch sqlite3_column_type(st, i) {
                case SQLITE_NULL: row[name] = NSNull()
                case SQLITE_INTEGER: row[name] = Int(sqlite3_column_int64(st, i))
                case SQLITE_FLOAT:
                    // 0.19.0: a number that isn't finite (infinity) can't cross to the app: the whole answer was
                    // dropped and the app got nothing, so the read failed every time. It crosses as nothing (null).
                    let d = sqlite3_column_double(st, i)
                    row[name] = d.isFinite ? d : NSNull()
                case SQLITE_BLOB:
                    let bytes = sqlite3_column_bytes(st, i)
                    if let p = sqlite3_column_blob(st, i), bytes > 0 { row[name] = Data(bytes: p, count: Int(bytes)).base64EncodedString() } else { row[name] = "" }
                default:
                    row[name] = sqlite3_column_text(st, i).map { String(cString: $0) } ?? ""
                }
            }
            out.append(row)
        }
        return out
    }

    static func run(_ db: OpaquePointer, _ sql: String, _ values: [Any]) throws -> (changes: Int, lastId: Int64) {
        let st = try prepare(db, sql, values)
        defer { sqlite3_finalize(st) }
        var r = sqlite3_step(st)
        while r == SQLITE_ROW { r = sqlite3_step(st) }
        guard r == SQLITE_DONE else { throw Failure(message: String(cString: sqlite3_errmsg(db))) }
        return (Int(sqlite3_changes(db)), sqlite3_last_insert_rowid(db))
    }

    /// 0.20.0: closes a file's connections (on `queue`): the reader first, then the writer, its
    /// write-ahead log folded in if it can be.
    static func shut(_ name: String) {
        readQueue.sync {
            if let r = readers.removeValue(forKey: name) { sqlite3_close(r) }
        }
        if let db = open.removeValue(forKey: name) {
            _ = try? exec(db, "PRAGMA wal_checkpoint(TRUNCATE)")
            sqlite3_close(db)
        }
    }

    /// 0.20.0: a database file's companions (its write-ahead log and the rest). A file that's
    /// replaced or deleted while these stay behind reads as "database disk image is malformed".
    static func removeCompanions(_ name: String) {
        guard let url = try? RestockStore.file(name) else { return }
        for tail in ["-wal", "-shm", "-journal"] {
            try? FileManager.default.removeItem(atPath: url.path + tail)
        }
    }

    static func name(_ call: CAPPluginCall) -> String { call.getString("db") ?? "restock.sqlite" }
    static func values(_ v: Any?) -> [Any] { (v as? [Any]) ?? [] }
}

extension RestockApplePlugin {
    @objc func sqlQuery(_ call: CAPPluginCall) {
        let sql = call.getString("sql") ?? ""
        let values = RestockSql.values(call.options["values"])
        let name = RestockSql.name(call)
        RestockSql.queue.async {
            do {
                let db = try RestockSql.connection(name)
                call.resolve(["rows": try RestockSql.rows(db, sql, values)])
            } catch {
                call.reject("SQL query failed: \(error.localizedDescription)")
            }
        }
    }

    /// 0.15.2: a read on the read-only connection (it doesn't wait behind writes). Before the file is
    /// there, or if that connection can't read it, the read goes the writing connection's way.
    @objc func sqlRead(_ call: CAPPluginCall) {
        let sql = call.getString("sql") ?? ""
        let values = RestockSql.values(call.options["values"])
        let name = RestockSql.name(call)
        RestockSql.readQueue.async {
            if let db = RestockSql.reader(name), let rows = try? RestockSql.rows(db, sql, values) {
                call.resolve(["rows": rows])
                return
            }
            RestockSql.queue.async {
                do {
                    let db = try RestockSql.connection(name)
                    call.resolve(["rows": try RestockSql.rows(db, sql, values)])
                } catch {
                    call.reject("SQL query failed: \(error.localizedDescription)")
                }
            }
        }
    }

    @objc func sqlRun(_ call: CAPPluginCall) {
        let sql = call.getString("sql") ?? ""
        let values = RestockSql.values(call.options["values"])
        let name = RestockSql.name(call)
        RestockSql.queue.async {
            do {
                let db = try RestockSql.connection(name)
                let r = try RestockSql.run(db, sql, values)
                call.resolve(["changes": r.changes, "lastId": Int(r.lastId)])
            } catch {
                call.reject("SQL failed: \(error.localizedDescription)")
            }
        }
    }

    @objc func sqlBatch(_ call: CAPPluginCall) {
        let ops = (call.options["ops"] as? [[String: Any]]) ?? []
        let name = RestockSql.name(call)
        RestockSql.queue.async {
            do {
                let db = try RestockSql.connection(name)
                // Inside a transaction already (the sync engine holds the database): part of it.
                let own = sqlite3_get_autocommit(db) != 0
                if own { try RestockSql.exec(db, "BEGIN IMMEDIATE") }
                do {
                    for op in ops {
                        let sql = op["sql"] as? String ?? ""
                        let values = (op["values"] as? [Any]) ?? []
                        _ = try RestockSql.run(db, sql, values)
                    }
                    if own { try RestockSql.exec(db, "COMMIT") }
                } catch {
                    if own { try? RestockSql.exec(db, "ROLLBACK") }
                    throw error
                }
                call.resolve()
            } catch {
                call.reject("SQL batch failed: \(error.localizedDescription)")
            }
        }
    }

    /// Keeps a copy of a file before it's first opened this way (once: an existing copy is kept).
    @objc func sqlKeepCopy(_ call: CAPPluginCall) {
        let name = call.getString("name") ?? ""
        let copy = call.getString("copy") ?? ""
        RestockSql.queue.async {
            do {
                let from = try RestockStore.file(name)
                let to = try RestockStore.file(copy)
                let fm = FileManager.default
                guard fm.fileExists(atPath: from.path) else {
                    call.resolve(["copied": false, "found": false])
                    return
                }
                if fm.fileExists(atPath: to.path) {
                    call.resolve(["copied": false, "found": true])
                    return
                }
                try fm.copyItem(at: from, to: to)
                call.resolve(["copied": true, "found": true])
            } catch {
                call.reject("Couldn't keep a copy of \(name): \(error.localizedDescription)")
            }
        }
    }

    /// 0.20.0: deletes a database file and its companions (Erase everything on a damaged database;
    /// the next call makes an empty one).
    @objc func sqlRemove(_ call: CAPPluginCall) {
        let name = RestockSql.name(call)
        RestockSql.queue.async {
            RestockSql.shut(name)
            do {
                let url = try RestockStore.file(name)
                if FileManager.default.fileExists(atPath: url.path) { try FileManager.default.removeItem(at: url) }
                RestockSql.removeCompanions(name)
                call.resolve()
            } catch {
                call.reject("Couldn't remove \(name): \(error.localizedDescription)")
            }
        }
    }

    /// 0.20.0: puts a rebuilt database in a damaged one's place. The damaged one is kept beside it
    /// (`keep`, replacing an older kept one) until the next repair.
    @objc func sqlSwap(_ call: CAPPluginCall) {
        let name = RestockSql.name(call)
        let with = call.getString("with") ?? ""
        let keep = call.getString("keep") ?? ""
        RestockSql.queue.async {
            RestockSql.shut(name)
            RestockSql.shut(with)
            do {
                let fm = FileManager.default
                let at = try RestockStore.file(name)
                let from = try RestockStore.file(with)
                guard fm.fileExists(atPath: from.path) else {
                    call.reject("Nothing rebuilt to put in place")
                    return
                }
                if !keep.isEmpty, fm.fileExists(atPath: at.path) {
                    let old = try RestockStore.file(keep)
                    if fm.fileExists(atPath: old.path) { try fm.removeItem(at: old) }
                    try fm.moveItem(at: at, to: old)
                } else if fm.fileExists(atPath: at.path) {
                    try fm.removeItem(at: at)
                }
                RestockSql.removeCompanions(name)
                try fm.moveItem(at: from, to: at)
                RestockSql.removeCompanions(with)
                call.resolve()
            } catch {
                call.reject("Couldn't put the rebuilt database in place: \(error.localizedDescription)")
            }
        }
    }

    /// 0.20.0: is the file sound? SQLite's own quick check (the tables and their pages; not every
    /// index entry). Resolves with what it said: "ok", or the first problems.
    @objc func sqlCheck(_ call: CAPPluginCall) {
        let name = RestockSql.name(call)
        RestockSql.queue.async {
            do {
                let db = try RestockSql.connection(name)
                let rows = try RestockSql.rows(db, "PRAGMA quick_check(5)", [])
                let said = rows.compactMap { $0.values.first as? String }
                call.resolve(["ok": said == ["ok"], "said": said.joined(separator: "; ")])
            } catch {
                call.resolve(["ok": false, "said": error.localizedDescription])
            }
        }
    }

    /// Closes a file (before it's replaced by a restore, say). The next call opens it again.
    @objc func sqlClose(_ call: CAPPluginCall) {
        let name = RestockSql.name(call)
        RestockSql.queue.async {
            RestockSql.shut(name)
            call.resolve()
        }
    }
}
