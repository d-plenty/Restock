package org.plentysoftware.restock;

import android.Manifest;
import android.content.Intent;
import android.net.Uri;
import android.provider.Settings;
import android.database.Cursor;
import android.database.sqlite.SQLiteCursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteProgram;
import android.database.sqlite.SQLiteStatement;
import androidx.activity.result.ActivityResult;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * The app's bridge to native code: SQLite access for the screens (src/lib/sql/native.ts),
 * the background schedule, "Check now", permissions and approximate location.
 *
 * Permissions are asked for by alias from JavaScript (checkPermissions / requestPermissions,
 * which Capacitor provides for every plugin).
 */
@CapacitorPlugin(
    name = "RestockNative",
    permissions = {
        @Permission(alias = "camera", strings = { Manifest.permission.CAMERA }),
        @Permission(alias = "location", strings = { Manifest.permission.ACCESS_COARSE_LOCATION }),
    }
)
public class RestockNativePlugin extends Plugin {
    /** One thread for database calls keeps them in order. */
    private final ExecutorService dbThread = Executors.newSingleThreadExecutor();
    private final ExecutorService checkThread = Executors.newSingleThreadExecutor();
    /** Shared price history downloads get their own thread, so Check now never waits behind one. */
    private final ExecutorService marketThread = Executors.newSingleThreadExecutor();

    private SQLiteDatabase db() {
        return RestockDatabase.get(getContext());
    }

    // ---------- SQL ----------

    // ---------- 0.15.1: which version of the app this is ----------

    /** "github" (the APK: F-Droid, Obtainium or GitHub) or "play" (Google Play). See productFlavors. 0.20.1: neither updates itself. */
    @PluginMethod
    public void channel(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("channel", BuildConfig.CHANNEL);
        call.resolve(ret);
    }

    // ---------- the search test, with the screen off (0.8.6) ----------

    @PluginMethod
    public void searchTestStart(PluginCall call) {
        try {
            SearchTestService.begin(getContext(), call.getInt("total", 0));
            call.resolve();
        } catch (Exception e) {
            // Android said no (rare): the test still runs while Restock is open.
            call.reject(e.getMessage());
        }
    }

    /** Updates the notification, and says whether its Stop button was tapped. */
    @PluginMethod
    public void searchTestProgress(PluginCall call) {
        SearchTestService.progress(getContext(), call.getInt("done", 0), call.getInt("total", 0), call.getString("text", ""));
        JSObject out = new JSObject();
        out.put("stop", SearchTestService.stopAsked);
        call.resolve(out);
    }

    @PluginMethod
    public void searchTestEnd(PluginCall call) {
        SearchTestService.end(getContext(), call.getString("title"), call.getString("text", ""));
        call.resolve();
    }

    /**
     * 0.12.9: opens the keyboard for the box the page has just put the cursor in (Add to pantry's
     * search box, say). A WebView doesn't always raise it for a cursor the page placed.
     */
    @PluginMethod
    public void showKeyboard(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                android.view.View web = getBridge().getWebView();
                web.requestFocus();
                android.view.inputmethod.InputMethodManager imm =
                    (android.view.inputmethod.InputMethodManager) getContext().getSystemService(android.content.Context.INPUT_METHOD_SERVICE);
                if (imm != null) imm.showSoftInput(web, android.view.inputmethod.InputMethodManager.SHOW_IMPLICIT);
            } catch (Exception ignored) {
                // no keyboard to show: typing still works once the box is tapped
            }
            call.resolve();
        });
    }

    /**
     * A pause that keeps time with the screen off: the WebView's own timers slow right down when
     * Restock isn't on screen, which would stretch a 1-second pause to a minute.
     */
    @PluginMethod
    public void pause(PluginCall call) {
        long ms = Math.max(0, Math.min(60000, call.getInt("ms", 1000)));
        new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(call::resolve, ms);
    }

    @PluginMethod
    public void sqlQuery(final PluginCall call) {
        final String sql = call.getString("sql");
        final JSArray values = call.getArray("values", new JSArray());
        dbThread.execute(() -> {
            try (Cursor c = db().rawQueryWithFactory(
                (database, driver, editTable, query) -> {
                    bindAll(query, values);
                    return new SQLiteCursor(driver, editTable, query);
                },
                sql, null, null)) {
                JSArray rows = new JSArray();
                String[] cols = c.getColumnNames();
                while (c.moveToNext()) {
                    JSObject row = new JSObject();
                    for (int i = 0; i < cols.length; i++) {
                        switch (c.getType(i)) {
                            case Cursor.FIELD_TYPE_NULL: row.put(cols[i], JSONObject.NULL); break;
                            case Cursor.FIELD_TYPE_INTEGER: row.put(cols[i], c.getLong(i)); break;
                            case Cursor.FIELD_TYPE_FLOAT: row.put(cols[i], c.getDouble(i)); break;
                            default: row.put(cols[i], c.getString(i));
                        }
                    }
                    rows.put(row);
                }
                JSObject ret = new JSObject();
                ret.put("rows", rows);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("SQL query failed: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void sqlRun(final PluginCall call) {
        final String sql = call.getString("sql");
        final JSArray values = call.getArray("values", new JSArray());
        dbThread.execute(() -> {
            try (SQLiteStatement st = db().compileStatement(sql)) {
                bindAll(st, values);
                String verb = sql.trim().toUpperCase(Locale.ROOT);
                JSObject ret = new JSObject();
                if (verb.startsWith("INSERT") || verb.startsWith("REPLACE")) {
                    long id = st.executeInsert();
                    ret.put("changes", id == -1 ? 0 : 1);
                    ret.put("lastId", id);
                } else if (verb.startsWith("UPDATE") || verb.startsWith("DELETE")) {
                    ret.put("changes", st.executeUpdateDelete());
                    ret.put("lastId", 0);
                } else {
                    st.execute();
                    ret.put("changes", 0);
                    ret.put("lastId", 0);
                }
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("SQL failed: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void sqlBatch(final PluginCall call) {
        final JSArray ops = call.getArray("ops", new JSArray());
        dbThread.execute(() -> {
            SQLiteDatabase db = db();
            db.beginTransaction();
            try {
                for (int i = 0; i < ops.length(); i++) {
                    JSONObject op = ops.getJSONObject(i);
                    JSONArray values = op.optJSONArray("values");
                    db.execSQL(op.getString("sql"), toArgs(values));
                }
                db.setTransactionSuccessful();
                call.resolve();
            } catch (Exception e) {
                call.reject("SQL batch failed: " + e.getMessage(), e);
            } finally {
                db.endTransaction();
            }
        });
    }

    private static void bindAll(SQLiteProgram p, JSONArray values) {
        if (values == null) return;
        for (int i = 0; i < values.length(); i++) {
            Object v = values.opt(i);
            int idx = i + 1;
            if (v == null || v == JSONObject.NULL) p.bindNull(idx);
            else if (v instanceof Boolean) p.bindLong(idx, ((Boolean) v) ? 1 : 0);
            else if (v instanceof Integer || v instanceof Long) p.bindLong(idx, ((Number) v).longValue());
            else if (v instanceof Number) p.bindDouble(idx, ((Number) v).doubleValue());
            else p.bindString(idx, String.valueOf(v));
        }
    }

    private static Object[] toArgs(JSONArray values) {
        if (values == null) return new Object[0];
        Object[] args = new Object[values.length()];
        for (int i = 0; i < values.length(); i++) {
            Object v = values.opt(i);
            if (v == null || v == JSONObject.NULL) args[i] = null;
            else if (v instanceof Boolean) args[i] = ((Boolean) v) ? 1L : 0L;
            else if (v instanceof Integer || v instanceof Long) args[i] = ((Number) v).longValue();
            else if (v instanceof Number) args[i] = ((Number) v).doubleValue();
            else args[i] = String.valueOf(v);
        }
        return args;
    }

    // ---------- background schedule ----------

    @PluginMethod
    public void scheduleChecks(PluginCall call) {
        boolean enabled = call.getBoolean("enabled", true);
        // 0.9.6: the set time of day comes from the phone's own settings (checkTime, checkIntervalHours,
        // checkWeekday); see PriceCheckWorker. `due`: a set time passed with no check (phone was off).
        boolean due = PriceCheckWorker.schedule(getContext(), enabled);
        JSObject ret = new JSObject();
        ret.put("scheduled", enabled);
        ret.put("due", due);
        call.resolve(ret);
    }

    // ---------- price helper (0.9.11) ----------

    /** Turns the price helper's half-hourly job on or off to match the saved settings. */
    @PluginMethod
    public void priceHelperSchedule(PluginCall call) {
        try {
            SQLiteDatabase db = RestockDatabase.get(getContext());
            PriceHelper.schedule(getContext(), RestockDatabase.ready(db) ? PriceChecker.readKv(db, "settings") : null);
            call.resolve();
        } catch (Exception e) {
            call.reject(String.valueOf(e.getMessage()));
        }
    }

    /** "Run a few now": the next few searches straight away. */
    @PluginMethod
    public void priceHelperRunNow(PluginCall call) {
        PriceHelper.runNow(getContext());
        call.resolve();
    }

    /** 0.10.11: "Run the whole list now": run after run until the week's list is done. */
    @PluginMethod
    public void priceHelperRunAll(PluginCall call) {
        PriceHelper.runAll(getContext());
        call.resolve();
    }

    /** 0.10.11: Stop the whole-list run. */
    @PluginMethod
    public void priceHelperStop(PluginCall call) {
        PriceHelper.stopAll(getContext());
        call.resolve();
    }

    /** "Test": does the collector at this address take this key? {ok, status?, error?} */
    @PluginMethod
    public void priceHelperTest(final PluginCall call) {
        final String url = call.getString("url", "");
        final String key = call.getString("key", "");
        checkThread.execute(() -> {
            org.json.JSONObject r = PriceHelper.test(url, key);
            JSObject ret = new JSObject();
            ret.put("ok", r.optBoolean("ok", false));
            if (r.has("status")) ret.put("status", r.optInt("status"));
            if (r.has("error")) ret.put("error", r.optString("error"));
            call.resolve(ret);
        });
    }

    // ---------- check now ----------

    /** Is a check asked for by the app shared with the household? Every one but a Check now pressed by hand (check.ts). */
    static boolean sharedCheck(boolean slot, boolean byHand) {
        return slot || !byHand;
    }

    @PluginMethod
    public void checkNow(final PluginCall call) {
        // 0.9.6: slot = this is the catch-up for a missed set time; it counts that time as done. A plain
        // "Check now" never touches the schedule.
        final boolean slot = Boolean.TRUE.equals(call.getBoolean("slot", false));
        // 0.20.2: byHand = someone pressed Check now: it reads every product. Any other check from the app
        // (a new phone's first, a catch-up) is shared with the household: what another phone read today is
        // left out (PriceChecker.run's `shared`), as on iPhone. 0.20.0 only shared the catch-up.
        final boolean shared = sharedCheck(slot, Boolean.TRUE.equals(call.getBoolean("byHand", false)));
        checkThread.execute(() -> {
            try {
                final java.time.Instant owed = slot ? PriceCheckWorker.owedSlot(getContext()) : null;
                // 0.11.1: if Android stops the app before this finishes, a background job finishes it.
                PriceCheckWorker.manualStarted(getContext());
                // 1.0.3: its progress reaches the app through PriceChecker.WATCH (set in load()), like any check's.
                PriceChecker.Result r = PriceChecker.run(getContext(), null, false, shared);
                if (owed != null) PriceCheckWorker.markServedNow(getContext(), owed);
                // 0.11.1: done here, so the safety net has nothing to do; and say so with a notification.
                PriceCheckWorker.manualFinished(getContext());
                // (not for the catch-up Restock runs by itself when it opens: nobody asked for that one)
                if (!slot) PriceChecker.checkedNotice(getContext(), r);
                JSObject errors = new JSObject();
                for (Map.Entry<String, String> e : r.errors.entrySet()) errors.put(e.getKey(), e.getValue());
                JSObject ret = new JSObject();
                ret.put("checked", r.checked);
                ret.put("updated", r.updated);
                ret.put("shared", r.shared);
                ret.put("errors", errors);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Price check failed: " + e.getMessage(), e);
            } finally {
                // 0.9.0: the shops' hidden pages aren't needed until next time.
                StoreWeb.blankAll();
            }
        });
    }

    // ---------- 0.9.14: Your data from the Restock server ----------

    /** GET /api/v3/data/{summary,stats,top,series}: the server's statistics, read as this phone. */
    @PluginMethod
    public void serverData(final PluginCall call) {
        final String path = call.getString("path", "");
        if (!path.matches("/data/(summary|stats|top|series)(\\?[A-Za-z0-9=&%._~-]{0,300})?")) {
            call.reject("Not something Your data reads.");
            return;
        }
        syncThread.execute(() -> {
            try {
                org.json.JSONObject o = SyncHub.get(getContext()).serverRead(path);
                call.resolve(new JSObject(o.toString()));
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Couldn't reach your Restock server.", e);
            }
        });
    }

    /**
     * 0.18.0: the phones on the Restock server, as an admin phone: GET /me and /phones, POST /phones
     * (a code for a new phone), PATCH and DELETE /phones/<device>. Sealed both ways (ServerFolder.sealedCall).
     */
    /** 0.18.3: what an admin phone asks its server for (ios/sync.ts ADMIN_PATHS is the same). */
    static final String ADMIN_PATHS = "/(me|phones(/[A-Za-z0-9_-]{1,64})?|approvals(/[A-Za-z0-9_-]{20,40}|\\?recent=1(&typed=1)?)?|confirm/challenge|settings|activity(\\?limit=\\d{1,4})?|browsers(/[A-Za-z0-9_-]{22})?|homeassistant(/(test|sync))?|data/(summary|autodelete)|recovery|passphrase|backupkey|server/(log|updates|restart))";

    @PluginMethod
    public void serverAdmin(final PluginCall call) {
        final String method = call.getString("method", "GET");
        final String path = call.getString("path", "");
        final JSObject body = call.getObject("body");
        // 0.18.3: Server admin: the phones, the requests for a yes, Data, Activity and Server settings
        // (the server checks again that this phone is an admin, for every one).
        boolean ok = method.matches("GET|POST|PUT|PATCH|DELETE") && path.matches(ADMIN_PATHS);
        if (!ok) {
            call.reject("Not something an admin phone does.");
            return;
        }
        syncThread.execute(() -> {
            try {
                org.json.JSONObject b = body == null ? ("GET".equals(method) ? null : new org.json.JSONObject()) : new org.json.JSONObject(body.toString());
                call.resolve(new JSObject(SyncHub.get(getContext()).serverAdmin(method, path, b).toString()));
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Couldn't reach your Restock server.", e);
            }
        });
    }

    /** 0.18.4: any phone's own requests about backups: the backup key's public half, and restoring a lost phone. */
    static final String PHONE_PATHS = "/(backupkey|restore)";

    @PluginMethod
    public void serverPhone(final PluginCall call) {
        final String method = call.getString("method", "GET");
        final String path = call.getString("path", "");
        final JSObject body = call.getObject("body");
        if (!method.matches("GET|POST") || !path.matches(PHONE_PATHS)) {
            call.reject("Not something a phone asks its server.");
            return;
        }
        syncThread.execute(() -> {
            try {
                org.json.JSONObject b = body == null ? ("GET".equals(method) ? null : new org.json.JSONObject()) : new org.json.JSONObject(body.toString());
                call.resolve(new JSObject(SyncHub.get(getContext()).serverPhone(method, path, b).toString()));
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Couldn't reach your Restock server.", e);
            }
        });
    }

    /** 0.18.4: this phone's backup up to the server (sealed in the app to the household's backup key), as base64. */
    @PluginMethod
    public void serverBackupPut(final PluginCall call) {
        final String data = call.getString("data", "");
        syncThread.execute(() -> {
            try {
                byte[] bytes = android.util.Base64.decode(data, android.util.Base64.NO_WRAP);
                if (bytes.length < 32 || bytes[0] != 'R' || bytes[1] != 'S' || bytes[2] != 'B' || bytes[3] != '1') throw new IllegalArgumentException("That isn't a sealed backup.");
                SyncHub.get(getContext()).serverBackupPut(bytes);
                JSObject out = new JSObject();
                out.put("size", bytes.length);
                call.resolve(out);
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Couldn't reach your Restock server.", e);
            }
        });
    }

    /** 0.18.4: a phone's backup from the server, as base64 ({} if there isn't one). */
    @PluginMethod
    public void serverBackupGet(final PluginCall call) {
        final String device = call.getString("device", "");
        if (!device.matches("[A-Za-z0-9_-]{1,64}")) {
            call.reject("That isn't a phone on the server.");
            return;
        }
        syncThread.execute(() -> {
            try {
                byte[] bytes = SyncHub.get(getContext()).serverBackupGet(device);
                JSObject out = new JSObject();
                if (bytes != null) out.put("data", android.util.Base64.encodeToString(bytes, android.util.Base64.NO_WRAP));
                call.resolve(out);
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Couldn't reach your Restock server.", e);
            }
        });
    }

    /** 0.10.0: POST /api/v3/data/spend: this phone's earlier spending, so the server's figures have it too. */
    @PluginMethod
    public void serverSpend(final PluginCall call) {
        final JSObject data = call.getData();
        syncThread.execute(() -> {
            try {
                org.json.JSONObject body = new org.json.JSONObject();
                body.put("rows", data.optJSONArray("rows") != null ? data.optJSONArray("rows") : new org.json.JSONArray());
                call.resolve(new JSObject(SyncHub.get(getContext()).serverSpend(body).toString()));
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Couldn't reach your Restock server.", e);
            }
        });
    }

    /** 0.11.0: POST /api/v3/data/seen: what this phone's searches found, kept on the household's own server too. */
    @PluginMethod
    public void serverSeen(final PluginCall call) {
        final JSObject data = call.getData();
        syncThread.execute(() -> {
            try {
                org.json.JSONObject body = new org.json.JSONObject();
                body.put("rows", data.optJSONArray("rows") != null ? data.optJSONArray("rows") : new org.json.JSONArray());
                call.resolve(new JSObject(SyncHub.get(getContext()).serverSeen(body).toString()));
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Couldn't reach your Restock server.", e);
            }
        });
    }

    // ---------- 0.9.14: Send prices back (PriceShare.java) ----------

    @PluginMethod
    public void sharePrices(final PluginCall call) {
        marketThread.execute(() -> {
            try {
                SQLiteDatabase mdb = RestockDatabase.get(getContext());
                int sent = PriceShare.sendNow(mdb, PriceChecker.readKv(mdb, "settings"));
                JSObject ret = new JSObject();
                ret.put("sent", sent);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Couldn't send prices: " + e.getMessage(), e);
            }
        });
    }

    // ---------- shared price history (testing) ----------

    @PluginMethod
    public void importMarket(final PluginCall call) {
        final boolean onlyUnmetered = Boolean.TRUE.equals(call.getBoolean("onlyUnmetered", false));
        marketThread.execute(() -> {
            try {
                if (onlyUnmetered && MarketData.onMobileData(getContext())) {
                    JSObject wait = new JSObject();
                    wait.put("products", 0);
                    wait.put("bytes", 0);
                    wait.put("byChain", new JSObject());
                    wait.put("errors", new JSObject());
                    wait.put("waitingForWifi", true);
                    call.resolve(wait);
                    return;
                }
                SQLiteDatabase mdb = RestockDatabase.get(getContext());
                MarketData.Result r = MarketData.importAll(mdb, PriceChecker.readKv(mdb, "settings"), (chain, bytes, products) -> {
                    JSObject e = new JSObject();
                    e.put("chain", chain);
                    e.put("bytes", bytes);
                    e.put("products", products);
                    notifyListeners("marketProgress", e);
                });
                JSObject byChain = new JSObject();
                for (Map.Entry<String, Integer> e : r.byChain.entrySet()) byChain.put(e.getKey(), e.getValue());
                JSObject errors = new JSObject();
                for (Map.Entry<String, String> e : r.errors.entrySet()) errors.put(e.getKey(), e.getValue());
                JSObject ret = new JSObject();
                ret.put("products", r.products);
                ret.put("bytes", r.bytes);
                ret.put("byChain", byChain);
                ret.put("errors", errors);
                com.getcapacitor.JSArray missing = new com.getcapacitor.JSArray();
                for (String m : r.missing) missing.put(m);
                ret.put("missing", missing);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Couldn't download shared price history: " + e.getMessage(), e);
            }
        });
    }

    // ---------- location & settings ----------

    @PluginMethod
    public void getLocation(PluginCall call) {
        if (getPermissionState("location") != PermissionState.GRANTED) {
            call.reject("Restock isn't allowed to use your location. You can allow it in Settings.", "NO_PERMISSION");
            return;
        }
        Locator.locate(getContext(), (loc, error) -> {
            if (loc == null) {
                call.reject(error, "UNAVAILABLE");
                return;
            }
            JSObject out = new JSObject();
            out.put("lat", loc.getLatitude());
            out.put("lon", loc.getLongitude());
            out.put("accuracy", (double) loc.getAccuracy());
            call.resolve(out);
        });
    }

    /** Opens Restock's page in Android Settings, for permissions that were turned down before. */
    @PluginMethod
    public void openAppSettings(PluginCall call) {
        Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getContext().getPackageName(), null));
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(i);
        call.resolve();
    }

    // ---------- stores through a real browser page ----------

    // 0.10.5: three shops' hidden pages at once (it was one at a time, so a slow shop held up every
    // shop behind it). Each shop's page still does one thing at a time (StoreWeb is per shop).
    private final java.util.concurrent.ExecutorService webThread = Executors.newFixedThreadPool(3);

    /** A shop the page names: built in, or one the person added (registered with its website). */
    private static boolean knownShop(String chain, String home) {
        if (chain.startsWith("custom-") && home != null) Shops.addCustom(chain, home);
        return Shops.known(chain);
    }

    /** A request made from inside the store's own web page (see StoreWeb). Resolves {status, body}. */
    @PluginMethod
    public void storeFetch(PluginCall call) {
        final String chain = call.getString("chain", "");
        final String method = call.getString("method", "GET");
        final String url = call.getString("url");
        final String body = call.getString("body");
        boolean known = knownShop(chain, call.getString("home"));
        // 0.9.0: the address is read against the shop's home page and has to land on the shop's own
        // site (its APIs, such as api.aldi.com.au, are on it). That refuses "//elsewhere" and
        // "/\elsewhere", which a browser would take to another site.
        boolean allowed = known && StoreWeb.onSite(chain, url) != null;
        if (!known || !allowed) {
            call.reject("Not a shop address Restock uses");
            return;
        }
        webThread.execute(() -> {
            try {
                String[] r = StoreWeb.get(getContext(), chain).get(method, url, body);
                JSObject out = new JSObject();
                out.put("status", Integer.parseInt(r[0]));
                out.put("body", r[1]);
                call.resolve(out);
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : e.toString());
            }
        });
    }

    /** 0.9.1: plain requests on their own cookies (barcode lookups), in order, off the screen's thread. */
    private final java.util.concurrent.ExecutorService plainThread = Executors.newSingleThreadExecutor();

    /**
     * 0.9.1: a plain request (not through a shop's page) that doesn't go with the in-app browser's
     * cookies, so not with any shop account signed in to in Restock. It uses the cookies in its own
     * jar (`jar`: "lookup" for barcode lookups), kept in memory until Restock closes (Net.Cookies).
     * Resolves {status, body, headers}.
     */
    @PluginMethod
    public void plainFetch(PluginCall call) {
        final String url = call.getString("url");
        final String method = call.getString("method", "GET");
        final String jar = call.getString("jar", "");
        final String body = call.getString("body");
        final int timeout = Math.max(1000, Math.min(60_000, call.getInt("timeoutMs", 20_000)));
        java.net.URI u = Net.strictUri(url);
        String scheme = u == null || u.getScheme() == null ? "" : u.getScheme().toLowerCase(Locale.ROOT);
        if (u == null || u.getHost() == null || !(scheme.equals("https") || scheme.equals("http"))) {
            call.reject("Not a web address");
            return;
        }
        if (jar == null || !jar.matches("[a-z]{1,20}") || !("GET".equals(method) || "POST".equals(method))) {
            call.reject("plainFetch needs a jar name and GET or POST");
            return;
        }
        final java.util.Map<String, String> headers = new java.util.LinkedHashMap<>();
        JSObject h = call.getObject("headers");
        if (h != null) for (java.util.Iterator<String> k = h.keys(); k.hasNext(); ) {
            String name = k.next();
            headers.put(name, h.optString(name, ""));
        }
        plainThread.execute(() -> {
            try {
                Net.Answer a = Net.plainFetch(jar, method, url, headers, body, timeout);
                JSObject got = new JSObject();
                for (Map.Entry<String, String> e : a.headers.entrySet()) got.put(e.getKey(), e.getValue());
                JSObject out = new JSObject();
                out.put("status", a.status);
                out.put("body", a.body);
                out.put("headers", got);
                call.resolve(out);
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : e.toString());
            }
        });
    }

    // ---------- 0.9.3: Home Assistant (HomeAssistant.java) ----------

    private final ExecutorService haThread = Executors.newSingleThreadExecutor();

    /** Saves the long-lived access token, sealed on this phone. It's never handed back. */
    @PluginMethod
    public void haSaveToken(PluginCall call) {
        final String token = call.getString("token", "");
        final String address = call.getString("address", "");
        haThread.execute(() -> {
            try {
                HomeAssistant.saveToken(getContext(), token, address);
                call.resolve();
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Couldn't save the token.");
            }
        });
    }

    /** 0.18.3: the saved token and its address, for Export data → Connections only (a locked file, or a copy sent straight across). */
    @PluginMethod
    public void haExportToken(PluginCall call) {
        haThread.execute(() -> {
            JSObject out = new JSObject();
            try {
                String[] t = HomeAssistant.exportToken(getContext());
                if (t != null) {
                    out.put("token", t[0]);
                    out.put("address", t[1]);
                }
            } catch (Exception ignored) {
                // none, or it can't be opened: the file goes without it
            }
            call.resolve(out);
        });
    }

    @PluginMethod
    public void haForgetToken(PluginCall call) {
        haThread.execute(() -> {
            HomeAssistant.forget(getContext());
            call.resolve();
        });
    }

    /** Resolves {saved}: whether a token is saved (not the token). */
    @PluginMethod
    public void haHasToken(PluginCall call) {
        JSObject out = new JSObject();
        out.put("saved", HomeAssistant.hasToken(getContext()));
        call.resolve(out);
    }

    /** A request to Home Assistant's API with the saved token (or `token`, typed in to test). Resolves {status, body}. */
    @PluginMethod
    public void haRequest(PluginCall call) {
        final String address = call.getString("address", "");
        final String method = call.getString("method", "GET");
        final String path = call.getString("path", "");
        final String body = call.getString("body");
        final String token = call.getString("token");
        haThread.execute(() -> {
            try {
                HomeAssistant.Answer a = HomeAssistant.request(getContext(), address, method, path, body, token);
                JSObject out = new JSObject();
                out.put("status", a.status);
                out.put("body", a.body);
                call.resolve(out);
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Couldn't reach Home Assistant.");
            }
        });
    }

    /** 0.9.4: rounds get a thread of their own, so Test connection (haRequest) never waits behind one. */
    private final ExecutorService haRoundThread = Executors.newSingleThreadExecutor();

    /**
     * 0.9.4: one Home Assistant round in Java (HaSync.java), the same as the background job's, one
     * at a time with it. `manual`: Sync now and Try again (also after the token was turned down).
     * Resolves { ran, restarted, busy, house, came, went, held, status }.
     */
    @PluginMethod
    public void haRound(PluginCall call) {
        final boolean manual = Boolean.TRUE.equals(call.getBoolean("manual", false));
        haRoundThread.execute(() -> {
            try {
                call.resolve(new JSObject(HomeAssistant.round(getContext(), manual).toJson().toString()));
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Couldn't sync with Home Assistant.");
            }
        });
    }

    /**
     * 0.9.4: the pairing was started afresh on the screens' side (a new address or list, a restore,
     * Erase everything: homeAssistant.ts resetHaPairing). Right away, not on a thread: it must be
     * counted before the database change that follows it reaches the database.
     */
    @PluginMethod
    public void haResetPairing(PluginCall call) {
        HaSync.resetPairing();
        call.resolve();
    }

    /** Opens a page of a shop's website in the hidden browser and returns it once drawn. Resolves {status, html, url}. */
    @PluginMethod
    public void storeRender(PluginCall call) {
        final String chain = call.getString("chain", "");
        final String url = call.getString("url");
        // 0.9.0: read strictly (StoreWeb.onShopSite), the same way the hidden browser is kept on the site.
        if (!knownShop(chain, call.getString("home")) || url == null || !StoreWeb.onShopSite(chain, url)) {
            call.reject("Not a page of a shop Restock uses");
            return;
        }
        webThread.execute(() -> {
            try {
                String[] r = StoreWeb.get(getContext(), chain).render(url);
                JSObject out = new JSObject();
                out.put("status", Integer.parseInt(r[0]));
                out.put("html", r[1]);
                out.put("url", r[2] == null || r[2].isEmpty() ? url : r[2]);
                call.resolve(out);
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : e.toString());
            }
        });
    }

    /** Shows the store's website so the user can clear its "are you human" check. Resolves when closed. */
    @PluginMethod
    public void openStore(PluginCall call) {
        final String chain = call.getString("chain", "coles");
        if (!knownShop(chain, call.getString("home"))) {
            call.reject("Not a shop Restock uses");
            return;
        }
        final String path = call.getString("path");
        final String message = call.getString("message");
        final boolean record = Boolean.TRUE.equals(call.getBoolean("record", false));
        final boolean pickStore = !record && Boolean.TRUE.equals(call.getBoolean("pickStore", false));
        getActivity().runOnUiThread(() -> StoreWeb.showUnblock(getActivity(), chain, path, message, record, pickStore, json -> {
            com.getcapacitor.JSObject out = new com.getcapacitor.JSObject();
            // evaluateJavascript hands back a JSON string literal ("\"[...]\""): the app unwraps it.
            // With pickStore, it's the store page's address instead (0.7.2).
            if (json != null) out.put(pickStore ? "storePage" : "recording", json);
            call.resolve(out);
        }));
    }

    // ---------- screen edges ----------

    /**
     * How far the status bar and navigation bar overlap the app, in CSS pixels, so the page can
     * keep clear of them even if the WebView's own safe-area values come through as zero. If
     * Android has already padded the app clear of the bars, the overlap is 0.
     */
    @PluginMethod
    @SuppressWarnings("deprecation") // getSystemWindowInset* is only used before Android 11
    public void getInsets(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            android.view.View decor = getActivity().getWindow().getDecorView();
            android.view.WindowInsets wi = decor.getRootWindowInsets();
            int top = 0;
            int bottom = 0;
            if (wi != null) {
                if (android.os.Build.VERSION.SDK_INT >= 30) {
                    android.graphics.Insets bars = wi.getInsets(android.view.WindowInsets.Type.systemBars() | android.view.WindowInsets.Type.displayCutout());
                    top = bars.top;
                    bottom = bars.bottom;
                } else {
                    top = wi.getSystemWindowInsetTop();
                    bottom = wi.getSystemWindowInsetBottom();
                }
            }
            float density = getActivity().getResources().getDisplayMetrics().density;
            JSObject out = new JSObject();
            out.put("top", Math.max(0, top - decor.getPaddingTop()) / density);
            out.put("bottom", Math.max(0, bottom - decor.getPaddingBottom()) / density);
            call.resolve(out);
        });
    }

    // ---------- 0.6.0: recall alerts ----------

    @PluginMethod
    public void scheduleRecalls(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", true));
        WorkManager wm = WorkManager.getInstance(getContext());
        if (enabled) {
            Constraints constraints = new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build();
            PeriodicWorkRequest req = new PeriodicWorkRequest.Builder(RecallWorker.class, 24, TimeUnit.HOURS).setConstraints(constraints).build();
            wm.enqueueUniquePeriodicWork(RecallWorker.UNIQUE_NAME, ExistingPeriodicWorkPolicy.KEEP, req);
        } else {
            wm.cancelUniqueWork(RecallWorker.UNIQUE_NAME);
        }
        call.resolve();
    }

    @PluginMethod
    public void checkRecalls(final PluginCall call) {
        checkThread.execute(() -> {
            try {
                RecallChecker.Result r = RecallChecker.run(getContext(), true);
                JSObject errors = new JSObject();
                for (Map.Entry<String, String> e : r.errors.entrySet()) errors.put(e.getKey(), e.getValue());
                JSObject ret = new JSObject();
                ret.put("checked", r.checked);
                ret.put("found", r.found);
                ret.put("fresh", r.fresh);
                ret.put("errors", errors);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Recall check failed: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void notify(PluginCall call) {
        java.util.List<String> lines = new java.util.ArrayList<>();
        lines.add(call.getString("body", ""));
        PriceChecker.notify(getContext(), call.getString("title", "Restock"), lines, call.getInt("id", 4300), call.getString("action"));
        call.resolve();
    }

    /**
     * 0.20.1: Restock no longer updates itself (the old "Check for updates" went, ready for the app
     * stores). Settings, About offers F-Droid and Obtainium instead: this hands one of their links
     * to the app that opens it ("fdroidrepos://…", "obtainium://…"), and when that app isn't on the
     * phone, opens `fallback` (a web page) in the browser. Only those two kinds of link and https.
     */
    @PluginMethod
    public void openApp(PluginCall call) {
        String url = call.getString("url", "");
        String fallback = call.getString("fallback", "");
        // 0.20.3: and Restock's own page in Google Play (the Play copy's About page), nothing else of the market's.
        boolean ours = url.startsWith("fdroidrepos://") || url.startsWith("obtainium://") || url.equals("market://details?id=org.plentysoftware.restock");
        if (!ours || (!fallback.isEmpty() && !fallback.startsWith("https://"))) {
            call.reject("Not a link Restock opens.");
            return;
        }
        JSObject out = new JSObject();
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            out.put("opened", "app");
        } catch (Exception e) {
            // The app isn't installed: its web page says how to get it.
            try {
                if (fallback.isEmpty()) throw e;
                Intent w = new Intent(Intent.ACTION_VIEW, Uri.parse(fallback));
                w.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(w);
                out.put("opened", "web");
            } catch (Exception e2) {
                out.put("opened", "none");
            }
        }
        call.resolve(out);
    }

    // ---------- 0.6.0: automatic backups into a folder the person picks ----------

    @PluginMethod
    public void pickFolder(PluginCall call) {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        startActivityForResult(call, i, "folderPicked");
    }

    @ActivityCallback
    private void folderPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != android.app.Activity.RESULT_OK || data == null || data.getData() == null) {
            call.reject("No folder picked");
            return;
        }
        Uri tree = data.getData();
        try {
            getContext().getContentResolver().takePersistableUriPermission(tree, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        } catch (Exception ignored) {
            // some pickers don't offer lasting access; writing still works this time
        }
        JSObject ret = new JSObject();
        ret.put("uri", tree.toString());
        ret.put("name", Backups.folderName(getContext(), tree));
        call.resolve(ret);
    }

    /** 0.9.11: can backups go in Documents/Restock backups without picking a folder (Android 10+)? */
    @PluginMethod
    public void backupDocuments(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("available", Backups.documentsAvailable());
        ret.put("uri", Backups.DOCUMENTS);
        ret.put("name", "Documents/Restock backups");
        call.resolve(ret);
    }

    @PluginMethod
    public void writeBackup(final PluginCall call) {
        final String uri = call.getString("uri");
        final String name = call.getString("name");
        final String json = call.getString("json");
        final int keep = call.getInt("keep", 5);
        dbThread.execute(() -> {
            try {
                int removed = Backups.DOCUMENTS.equals(uri)
                    ? Backups.writeDocuments(getContext(), name, json, keep)
                    : Backups.write(getContext(), Uri.parse(uri), name, json, keep);
                JSObject ret = new JSObject();
                ret.put("written", name);
                ret.put("removed", removed);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject(e.getMessage() == null ? "Couldn't write the backup" : e.getMessage(), e);
            }
        });
    }

    // ---------- 0.6.0: receipt photos in Restock's private storage ----------

    private java.io.File appFile(String path) throws Exception {
        java.io.File base = getContext().getFilesDir().getCanonicalFile();
        java.io.File f = new java.io.File(base, path).getCanonicalFile();
        if (!f.getPath().startsWith(base.getPath() + java.io.File.separator)) throw new Exception("Not a Restock file");
        return f;
    }

    @PluginMethod
    public void writeAppFile(final PluginCall call) {
        dbThread.execute(() -> {
            try {
                java.io.File f = appFile(call.getString("path"));
                java.io.File dir = f.getParentFile();
                if (dir != null && !dir.exists() && !dir.mkdirs()) throw new Exception("Couldn't make the folder");
                byte[] bytes = android.util.Base64.decode(call.getString("data", ""), android.util.Base64.DEFAULT);
                try (java.io.FileOutputStream out = new java.io.FileOutputStream(f)) {
                    out.write(bytes);
                }
                call.resolve();
            } catch (Exception e) {
                call.reject("Couldn't save the file: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void readAppFile(final PluginCall call) {
        dbThread.execute(() -> {
            try {
                java.io.File f = appFile(call.getString("path"));
                byte[] bytes = java.nio.file.Files.readAllBytes(f.toPath());
                JSObject ret = new JSObject();
                ret.put("data", android.util.Base64.encodeToString(bytes, android.util.Base64.NO_WRAP));
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Couldn't read the file: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void deleteAppFile(final PluginCall call) {
        dbThread.execute(() -> {
            try {
                java.io.File f = appFile(call.getString("path"));
                if (f.exists() && !f.delete()) throw new Exception("Couldn't delete it");
                call.resolve();
            } catch (Exception e) {
                call.reject(e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void appFilesSize(final PluginCall call) {
        dbThread.execute(() -> {
            try {
                java.io.File dir = appFile(call.getString("dir", "receipts"));
                long total = 0;
                java.io.File[] files = dir.listFiles();
                if (files != null) for (java.io.File f : files) total += f.length();
                JSObject ret = new JSObject();
                ret.put("bytes", total);
                call.resolve(ret);
            } catch (Exception e) {
                JSObject ret = new JSObject();
                ret.put("bytes", 0);
                call.resolve(ret);
            }
        });
    }

    // 0.9.0: downloadAppFile (any https file into Restock's private storage) is gone: nothing used it.

    /** Where a file in Restock's private storage is (for the app to load it), and whether it's there. */
    @PluginMethod
    public void appFileInfo(PluginCall call) {
        try {
            java.io.File f = appFile(call.getString("path"));
            JSObject ret = new JSObject();
            ret.put("uri", android.net.Uri.fromFile(f).toString());
            ret.put("exists", f.exists());
            ret.put("bytes", f.exists() ? f.length() : 0);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject(e.getMessage(), e);
        }
    }

    /** Removes a folder in Restock's private storage (removing the receipt reader). */
    @PluginMethod
    public void deleteAppDir(final PluginCall call) {
        dbThread.execute(() -> {
            try {
                java.io.File d = appFile(call.getString("path"));
                java.io.File[] files = d.listFiles();
                if (files != null) for (java.io.File f : files) f.delete();
                d.delete();
                call.resolve();
            } catch (Exception e) {
                call.reject(e.getMessage(), e);
            }
        });
    }

    // ---------- 0.6.0: app icon colour, widgets ----------

    @PluginMethod
    public void setAppIcon(PluginCall call) {
        boolean ok = AppIcons.set(getContext(), call.getString("id", "green"));
        JSObject ret = new JSObject();
        ret.put("ok", ok);
        call.resolve(ret);
    }

    @PluginMethod
    public void updateWidgets(PluginCall call) {
        Widgets.saveFromApp(getContext(), call.getString("data", "{}"));
        call.resolve();
    }

    // ---------- 0.9.0: copying ----------

    /**
     * Copies text to the clipboard. sensitive (the recovery key): marked so Android 13 and later
     * doesn't show it in the "Copied" preview, and keyboards leave it out of their clipboard history.
     */
    @PluginMethod
    public void copyText(PluginCall call) {
        final String text = call.getString("text", "");
        final boolean sensitive = Boolean.TRUE.equals(call.getBoolean("sensitive", false));
        new android.os.Handler(android.os.Looper.getMainLooper()).post(() -> {
            try {
                android.content.ClipboardManager cm =
                    (android.content.ClipboardManager) getContext().getSystemService(android.content.Context.CLIPBOARD_SERVICE);
                if (cm == null) throw new IllegalStateException("No clipboard on this phone");
                android.content.ClipData clip = android.content.ClipData.newPlainText(sensitive ? "Restock recovery key" : "Restock", text);
                if (sensitive) {
                    android.os.PersistableBundle extras = new android.os.PersistableBundle();
                    // ClipDescription.EXTRA_IS_SENSITIVE (Android 13); older Android ignores it, some keyboards still use it.
                    extras.putBoolean("android.content.extra.IS_SENSITIVE", true);
                    clip.getDescription().setExtras(extras);
                }
                cm.setPrimaryClip(clip);
                call.resolve();
            } catch (Exception e) {
                call.reject("Couldn't copy it: " + e.getMessage(), e);
            }
        });
    }

    // ---------- 0.6.0: shared links and app icon shortcuts ----------

    private JSObject pendingAction;

    /** "share" (text from another app's share menu), or a shortcut / notification: "scan", "list", "receipt", "recalls". */
    static JSObject actionFrom(Intent intent) {
        if (intent == null) return null;
        JSObject a = new JSObject();
        if (Intent.ACTION_SEND.equals(intent.getAction())) {
            String text = intent.getStringExtra(Intent.EXTRA_TEXT);
            String subject = intent.getStringExtra(Intent.EXTRA_SUBJECT);
            if (text == null && subject == null) return null;
            // 0.10.7: "Restock: Search shops" in the share menu (the SearchShops alias) searches;
            // "Restock: Add to shopping list" adds.
            android.content.ComponentName via = intent.getComponent();
            boolean search = via != null && via.getClassName().endsWith(".SearchShops");
            a.put("action", search ? "search" : "share");
            a.put("text", ((subject != null && (text == null || !text.contains(subject))) ? subject + " " : "") + (text == null ? "" : text));
            return a;
        }
        String act = intent.getStringExtra("restockAction");
        if (act == null) return null;
        a.put("action", act);
        return a;
    }

    @Override
    public void load() {
        // 0.9.1: in front of the cookie handler Capacitor has just set up (see Net.Cookies).
        Net.installCookies();
        if (getActivity() != null) {
            pendingAction = actionFrom(getActivity().getIntent());
            consume(getActivity().getIntent());
        }
        // 0.8.0: another phone's changes arrived; open screens refresh.
        SyncHub.onChanged = () -> notifyListeners("syncChanged", new JSObject());
        // 1.0.3: and the step it's on before the products (waiting for another check, syncing first).
        PriceChecker.STEP = (step) -> {
            JSObject e = new JSObject();
            e.put("step", step);
            notifyListeners("checkStep", e);
        };
        // 1.0.3: every check's progress reaches the app (PriceChecker.WATCH), whoever started it.
        PriceChecker.WATCH = (done, total) -> {
            JSObject e = new JSObject();
            e.put("done", done);
            e.put("total", total);
            notifyListeners("checkProgress", e);
        };
        // 0.9.4: Home Assistant's settings and token for the server's handover or upgrade (sealed by ServerSync).
        HomeAssistant.install(getContext());
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        // Opening Restock syncs with the household's phones on this Wi-Fi (0.8.0).
        syncThread.execute(() -> {
            SyncHub hub = SyncHub.get(getContext());
            if (!hub.paired()) return;
            SyncService.startIfWanted(getContext());
            hub.syncAll();
            notifyListeners("syncDone", syncInfoObject(hub));
        });
    }

    // ---------- 0.8.0: phone-to-phone sync ----------

    private final ExecutorService syncThread = Executors.newSingleThreadExecutor();

    private JSObject syncInfoObject(SyncHub hub) {
        JSObject o = new JSObject();
        // 0.16.0: what this phone is called before anyone names it (its model), so the app can tell
        // a phone that was never renamed from one someone named (lib/myName.ts).
        o.put("defaultName", SyncHub.defaultName());
        try {
            hub.upgradeOldPairing();
            boolean ready = hub.ready();
            o.put("paired", ready && hub.paired());
            if (ready) {
                o.put("device", hub.engine.device());
                o.put("name", hub.engine.name());
                String hh = hub.engine.householdValue("name");
                o.put("household", hh != null ? hh : hub.engine.meta("household"));
                o.put("isOwner", hub.paired() && hub.household.isOwner());
                o.put("notice", hub.engine.meta("notice"));
                // 0.20.3: a phone in the household that's too old to sync with (SyncEngine.noteOldPeer)
                String oldPeer = hub.engine.meta("old_peer");
                if (oldPeer != null) o.put("oldPeer", new JSONObject(oldPeer));
                JSArray members = new JSArray();
                if (hub.paired()) for (JSONObject m : hub.household.members()) members.put(m);
                o.put("members", members);
                o.put("shareCards", hub.engine.shareCards());
                // 0.8.5: what the household shares, what this phone chose, and what it syncs.
                o.put("householdTabs", tabsArray(hub.engine.householdTabs()));
                o.put("myTabs", tabsArray(hub.engine.myTabs()));
                o.put("tabs", tabsArray(hub.engine.tabs()));
                o.put("handoverTo", hub.paired() ? hub.household.handingOverTo() : null);
                // 0.9.0: the recovery key (whether there is one to save) and folder sync.
                boolean owner = hub.paired() && hub.household.isOwner();
                o.put("hasRecovery", owner && hub.engine.meta("recovery") != null);
                o.put("recoverySaved", owner && hub.household.recoverySaved());
                o.put("canRecover", hub.paired() && !owner && hub.engine.householdValue("recovery") != null);
                String folder = hub.folder();
                o.put("folder", folder);
                // 0.9.1: a Nextcloud or other WebDAV server ("cloud.example.com · Restock"), or a folder on the phone.
                String kind = hub.folderKind();
                o.put("folderKind", kind);
                o.put("folderName", folder == null ? null : "folder".equals(kind) ? Backups.folderName(getContext(), Uri.parse(folder)) : SyncDav.describe(folder));
                o.put("folderAt", hub.engine.meta("folder_at"));
                o.put("shareReceipts", hub.paired() && hub.engine.shareReceipts());
                o.put("onWifi", hub.onLan());
                o.put("folderError", hub.folderError);
                // 0.9.0: other phones' files in the folder that couldn't be opened, and a phone whose date looks wrong.
                String unread = hub.engine.meta("folder_unread");
                o.put("folderUnread", unread == null ? 0 : Integer.parseInt(unread));
                // 0.9.2: the Restock server.
                o.put("server", hub.serverOn());
                o.put("serverHome", hub.engine.meta("server_home"));
                o.put("serverAway", hub.engine.meta("server_away"));
                o.put("serverReached", hub.serverReached);
                o.put("serverAt", hub.engine.meta("server_at"));
                o.put("serverError", hub.serverError);
                String sUnread = hub.engine.meta("server_unread");
                o.put("serverUnread", sUnread == null ? 0 : Integer.parseInt(sUnread));
                String sFiles = hub.engine.meta("server_files");
                o.put("serverFiles", sFiles == null ? 0 : Integer.parseInt(sFiles));
                String offPrices = hub.engine.meta("server_off_prices");
                o.put("serverPrices", offPrices == null ? 0 : Long.parseLong(offPrices));
                o.put("serverPhotos", hub.offloadedPhotos());
                String waiting = hub.engine.meta("server_off_waiting");
                o.put("serverWaiting", waiting == null ? 0 : Integer.parseInt(waiting));
                // 0.9.4: a v3 server's house: what this phone calls it, what it shares with it, Wi-Fi sync.
                boolean v3 = "3".equals(hub.engine.meta("server_api"));
                boolean house = hub.paired() && hub.household.isHouse();
                o.put("serverApi", hub.serverOn() ? (v3 ? 3 : 2) : null);
                o.put("house", house);
                o.put("serverLabel", hub.engine.meta("server_label"));
                o.put("serverMemberLabel", hub.engine.meta("server_member_label"));
                o.put("serverMode", hub.engine.meta("server_mode"));
                o.put("serverHandover", hub.engine.meta("server_handover"));
                o.put("wifiSync", hub.wifiOn());
                o.put("shareReceiptsMine", hub.engine.shareReceipts() || !"0".equals(hub.engine.meta("share_receipts")));
                o.put("takeBack", new JSArray(SyncHousehold.keysOf(hub.engine.takeBackKinds())));
                JSONObject row = hub.paired() ? hub.household.serverRow() : null;
                if (row != null) {
                    JSObject sr = new JSObject();
                    sr.put("home", row.optString("home"));
                    sr.put("away", row.isNull("away") ? null : row.optString("away"));
                    sr.put("keepMonths", row.isNull("keepMonths") ? null : row.opt("keepMonths"));
                    o.put("serverRow", sr);
                }
                // A household that's now a server's house, with this phone not on the server yet.
                o.put("serverOffer", row != null && !hub.serverOn());
                String warn = hub.engine.meta("clock_warn");
                if (warn != null) {
                    String who = null;
                    for (JSONObject m : hub.household.members()) if (warn.equals(m.optString("device"))) who = m.optString("name");
                    o.put("clockWarning", who != null ? who : "Another phone");
                }
                o.put("keepReady", hub.keepReady());
                JSArray peers = new JSArray();
                for (JSONObject r : hub.engine.db.query("SELECT device, name, synced_at FROM sync_peers ORDER BY synced_at DESC")) {
                    JSObject p = new JSObject();
                    p.put("device", r.optString("device"));
                    p.put("name", r.isNull("name") ? null : r.optString("name"));
                    p.put("syncedAt", r.isNull("synced_at") ? null : r.optString("synced_at"));
                    peers.put(p);
                }
                o.put("peers", peers);
            }
            o.put("batteryExempt", hub.batteryExempt());
            // 0.10.2: Android's own "Restricted" battery setting for Restock (background work held).
            o.put("backgroundRestricted", backgroundRestricted());
            o.put("lastSyncAt", hub.lastSyncAt);
            o.put("lastError", hub.lastError);
            o.put("listening", hub.port() > 0);
            o.put("maker", android.os.Build.MANUFACTURER);
        } catch (Exception e) {
            o.put("error", e.getMessage());
        }
        return o;
    }

    private static JSArray tabsArray(java.util.Set<String> tabs) {
        JSArray a = new JSArray();
        for (String t : SyncEngine.ALL_TABS) if (tabs.contains(t)) a.put(t);
        return a;
    }

    /** Tabs from the screens (["pantry", "keg"]), or null when not given. */
    private static java.util.Set<String> tabsFrom(PluginCall call, String key) {
        JSArray a = call.getArray(key, null);
        if (a == null) return null;
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < a.length(); i++) b.append(i == 0 ? "" : ",").append(a.optString(i));
        return SyncEngine.parseTabs(b.toString());
    }

    @PluginMethod
    public void syncInfo(PluginCall call) {
        syncThread.execute(() -> call.resolve(syncInfoObject(SyncHub.get(getContext()))));
    }

    /** Starts (or reuses) the household and returns the pairing code to show as a QR code. */
    @PluginMethod
    public void syncInvite(PluginCall call) {
        final String household = call.getString("household", "");
        final boolean shareCards = Boolean.TRUE.equals(call.getBoolean("shareCards", false));
        final java.util.Set<String> tabs = tabsFrom(call, "tabs");
        syncThread.execute(() -> {
            try {
                SyncHub hub = SyncHub.get(getContext());
                JSObject r = new JSObject();
                r.put("code", hub.invite(household, shareCards, tabs));
                r.put("expiresInMs", SyncHousehold.CODE_LIFE_MS);
                SyncService.startIfWanted(getContext());
                call.resolve(r);
            } catch (Exception e) {
                call.reject(e.getMessage(), e);
            }
        });
    }

    /** 0.9.3: start a household with this phone as the owner, without showing a code (the Restock server's Connect). */
    @PluginMethod
    public void syncStartHousehold(PluginCall call) {
        final String household = call.getString("household", "");
        final boolean shareCards = Boolean.TRUE.equals(call.getBoolean("shareCards", false));
        final java.util.Set<String> tabs = tabsFrom(call, "tabs");
        syncThread.execute(() -> {
            try {
                SyncHub hub = SyncHub.get(getContext());
                hub.startHousehold(household, shareCards, tabs);
                SyncService.startIfWanted(getContext());
                call.resolve(syncInfoObject(hub));
            } catch (Exception e) {
                call.reject(e.getMessage() == null ? "Couldn't start the household." : e.getMessage(), e);
            }
        });
    }

    /** 0.8.5: what a code's household is, before joining (name, owner, what it shares, the owner's settings). */
    @PluginMethod
    public void syncPeek(PluginCall call) {
        final String code = call.getString("code", "");
        syncThread.execute(() -> {
            try {
                JSONObject got = SyncHub.get(getContext()).peek(code);
                JSObject r = new JSObject();
                r.put("household", got.optString("household", null));
                r.put("ownerName", got.optString("ownerName", null));
                // An owner on 0.8.4 or older doesn't say: it shares everything.
                JSONArray tabs = got.optJSONArray("tabs");
                r.put("tabs", tabs != null ? tabs : SyncEngine.tabsJson(SyncEngine.parseTabs((String) null)));
                if (got.has("settings")) r.put("settings", got.getString("settings"));
                call.resolve(r);
            } catch (Exception e) {
                call.reject(e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void syncJoin(PluginCall call) {
        final String code = call.getString("code", "");
        final boolean replace = Boolean.TRUE.equals(call.getBoolean("replace", false));
        final boolean shareCards = Boolean.TRUE.equals(call.getBoolean("shareCards", false));
        final java.util.Set<String> tabs = tabsFrom(call, "tabs");
        syncThread.execute(() -> {
            try {
                SyncHub hub = SyncHub.get(getContext());
                JSONObject got = hub.join(code, replace, shareCards, tabs);
                SyncService.startIfWanted(getContext());
                SyncHub.Summary s = hub.syncAll();
                JSObject r = syncInfoObject(hub);
                if (got.has("settings")) r.put("settings", got.getString("settings"));
                r.put("ownerName", got.optString("ownerName", null));
                r.put("reached", s.reached);
                r.put("received", s.received);
                call.resolve(r);
            } catch (Exception e) {
                call.reject(e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void syncNow(PluginCall call) {
        syncThread.execute(() -> {
            SyncHub hub = SyncHub.get(getContext());
            SyncHub.Summary s = hub.syncAll();
            JSObject r = syncInfoObject(hub);
            r.put("reached", s.reached);
            r.put("received", s.received);
            r.put("sent", s.sent);
            // 0.9.4: what Sync now did, for its message (never about the Wi-Fi's phones with Wi-Fi sync off).
            r.put("wifi", s.wifi);
            r.put("viaServer", s.viaServer);
            r.put("viaFolder", s.viaFolder);
            r.put("names", new JSArray(s.names));
            call.resolve(r);
        });
    }

    /**
     * 0.9.3: the quick check with the Restock server while Restock is open (sync.ts, every 60 s).
     * On its own thread, so it never waits behind a sync the screens started; SyncHub skips it while
     * any round is going. Resolves { received } (-1: didn't look).
     */
    @PluginMethod
    public void syncServerPoll(PluginCall call) {
        pollThread.execute(() -> {
            JSObject r = new JSObject();
            try {
                SyncHub hub = SyncHub.get(getContext());
                r.put("received", hub.ready() ? hub.pollServer() : -1);
            } catch (Exception e) {
                r.put("received", -1);
            }
            call.resolve(r);
        });
    }

    private final ExecutorService pollThread = Executors.newSingleThreadExecutor();

    /** Changes this phone's name, card sharing or "stay ready to sync". */
    @PluginMethod
    public void syncSet(PluginCall call) {
        final String name = call.getString("name");
        final Boolean shareCards = call.getBoolean("shareCards");
        final Boolean keepReady = call.getBoolean("keepReady");
        final String householdName = call.getString("household");
        final java.util.Set<String> myTabs = tabsFrom(call, "tabs");
        final java.util.Set<String> householdTabs = tabsFrom(call, "householdTabs");
        final Boolean householdReceipts = call.getBoolean("householdReceipts");
        syncThread.execute(() -> {
            try {
                SyncHub hub = SyncHub.get(getContext());
                if (myTabs != null && hub.paired()) hub.setMyTabs(myTabs);
                if (householdTabs != null && hub.paired()) hub.setHouseholdTabs(householdTabs);
                // 0.9.1, owner: "Share receipts with the household".
                if (householdReceipts != null && hub.paired()) hub.setHouseholdReceipts(householdReceipts);
                if (name != null && !name.trim().isEmpty()) hub.household.rename(name.trim());
                if (householdName != null && !householdName.trim().isEmpty() && hub.paired()) hub.household.renameHousehold(householdName.trim());
                if (shareCards != null) hub.engine.setShareCards(shareCards);
                if (keepReady != null) {
                    hub.engine.setMeta("keep_ready", keepReady ? "1" : "0");
                    if (keepReady) SyncService.startIfWanted(getContext());
                    else getContext().stopService(new Intent(getContext(), SyncService.class));
                }
                call.resolve(syncInfoObject(hub));
            } catch (Exception e) {
                call.reject(e.getMessage(), e);
            }
        });
    }

    /** The sheet showing a code was closed: the code stops working. */
    @PluginMethod
    public void syncCloseInvite(PluginCall call) {
        syncThread.execute(() -> {
            try {
                SyncHub.get(getContext()).closeInvite();
            } catch (Exception ignored) {
                // nothing open
            }
            call.resolve();
        });
    }

    /** Owner: take a phone out of the household. */
    @PluginMethod
    public void syncRemove(PluginCall call) {
        final String device = call.getString("device", "");
        syncThread.execute(() -> {
            try {
                SyncHub hub = SyncHub.get(getContext());
                hub.remove(device);
                call.resolve(syncInfoObject(hub));
            } catch (Exception e) {
                call.reject(e.getMessage(), e);
            }
        });
    }

    /** Owner: make another phone the owner. */
    @PluginMethod
    public void syncHandOver(PluginCall call) {
        final String device = call.getString("device", "");
        syncThread.execute(() -> {
            try {
                SyncHub hub = SyncHub.get(getContext());
                hub.handOver(device);
                call.resolve(syncInfoObject(hub));
            } catch (Exception e) {
                call.reject(e.getMessage(), e);
            }
        });
    }

    /** Owner: never mind making another phone the owner. */
    @PluginMethod
    public void syncCancelHandOver(PluginCall call) {
        syncThread.execute(() -> {
            try {
                SyncHub hub = SyncHub.get(getContext());
                hub.cancelHandOver();
                call.resolve(syncInfoObject(hub));
            } catch (Exception e) {
                call.reject(e.getMessage(), e);
            }
        });
    }

    // ---------- 0.9.0: the recovery key and folder sync ----------

    /** Owner: shows the recovery key, after the phone's screen lock if it has one. */
    @PluginMethod
    public void syncRecovery(PluginCall call) {
        android.app.KeyguardManager km = (android.app.KeyguardManager) getContext().getSystemService(android.content.Context.KEYGUARD_SERVICE);
        if (km != null && km.isKeyguardSecure()) {
            Intent i = km.createConfirmDeviceCredentialIntent("Your recovery key", "Unlock to see your household's recovery key");
            if (i != null) {
                startActivityForResult(call, i, "recoveryUnlocked");
                return;
            }
        }
        giveRecovery(call);
    }

    @ActivityCallback
    private void recoveryUnlocked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != android.app.Activity.RESULT_OK) {
            call.reject("Not unlocked");
            return;
        }
        giveRecovery(call);
    }

    private void giveRecovery(PluginCall call) {
        syncThread.execute(() -> {
            try {
                SyncHub hub = SyncHub.get(getContext());
                hub.household.ensureRecovery();
                String k = hub.household.recovery();
                if (k == null) throw new IllegalStateException("Only the owner phone has the recovery key.");
                JSObject r = new JSObject();
                r.put("key", k);
                call.resolve(r);
            } catch (Exception e) {
                call.reject(e.getMessage(), e);
            }
        });
    }

    /** Owner: the person saved the recovery key; or (fresh: true) wants a new one. */
    @PluginMethod
    public void syncRecoverySaved(PluginCall call) {
        final boolean fresh = Boolean.TRUE.equals(call.getBoolean("fresh", false));
        final String shown = call.getString("key", null);
        syncThread.execute(() -> {
            try {
                SyncHub hub = SyncHub.get(getContext());
                if (fresh) {
                    hub.household.newRecovery();
                    new Thread(hub::syncAll).start();
                } else {
                    // Only the key the person was shown counts as saved.
                    String now = hub.household.recovery();
                    if (shown != null && now != null && !now.equals(shown)) throw new IllegalStateException("The recovery key changed. Open it again and save the new one.");
                    hub.household.setRecoverySaved();
                }
                call.resolve(syncInfoObject(hub));
            } catch (Exception e) {
                call.reject(e.getMessage(), e);
            }
        });
    }

    /** Takes over as owner with the recovery key (the owner phone was lost). */
    @PluginMethod
    public void syncTakeOver(PluginCall call) {
        final String key = call.getString("key", "");
        syncThread.execute(() -> {
            try {
                SyncHub hub = SyncHub.get(getContext());
                hub.syncAll(); // the newest household record first
                hub.household.takeOver(key);
                hub.readvertise();
                new Thread(hub::syncAll).start();
                call.resolve(syncInfoObject(hub));
            } catch (Exception e) {
                call.reject(e.getMessage(), e);
            }
        });
    }

    /**
     * Sync through a folder picked on the phone (uri), or stop (no uri: also forgets a WebDAV or
     * Nextcloud sign-in). 0.9.1: a picked folder is tried out first (a test file written, read
     * back and deleted); one that fails is turned down with a message.
     */
    @PluginMethod
    public void syncSetFolder(PluginCall call) {
        final String uri = call.getString("uri", null);
        syncThread.execute(() -> {
            try {
                SyncHub hub = SyncHub.get(getContext());
                if (uri == null) hub.setFolder(null);
                else {
                    hub.setPickedFolder(uri);
                    hub.schedule();
                    hub.syncAll(); // the folder straight away (and any phones on this Wi-Fi)
                }
                call.resolve(syncInfoObject(hub));
            } catch (Exception e) {
                call.reject(e.getMessage(), e);
            }
        });
    }

    /** 0.9.1: sync away from home through a WebDAV server: its address, user name, password and a folder in it. */
    @PluginMethod
    public void syncSetWebDav(PluginCall call) {
        final String url = call.getString("url", "");
        final String user = call.getString("user", "");
        final String password = call.getString("password", "");
        final String folder = call.getString("folder", SyncDav.DEFAULT_FOLDER);
        new Thread(() -> {
            try {
                SyncHub hub = SyncHub.get(getContext());
                hub.setWebDav(SyncDav.folderUrl(url, folder), user, password, "webdav");
                syncThread.execute(() -> {
                    hub.schedule();
                    hub.syncAll();
                    call.resolve(syncInfoObject(hub));
                });
            } catch (Exception e) {
                call.reject(e.getMessage() == null ? "Couldn't use that server." : e.getMessage(), e);
            }
        }, "restock-webdav").start();
    }

    /**
     * 0.9.1, "Sign in to Nextcloud" (Login Flow v2): opens Nextcloud's sign-in page in the browser
     * and waits (up to 20 minutes) for the person to finish there. Resolves with cancelled: true
     * after syncNextcloudCancel().
     */
    @PluginMethod
    public void syncNextcloud(PluginCall call) {
        final String server = call.getString("server", "");
        final String folder = call.getString("folder", SyncDav.DEFAULT_FOLDER);
        new Thread(() -> {
            try {
                SyncHub hub = SyncHub.get(getContext());
                boolean done = hub.signInNextcloud(server, folder, url -> {
                    Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                    i.addCategory(Intent.CATEGORY_BROWSABLE);
                    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    getContext().startActivity(i);
                });
                if (!done) {
                    JSObject r = new JSObject();
                    r.put("cancelled", true);
                    call.resolve(r);
                    return;
                }
                syncThread.execute(() -> {
                    hub.schedule();
                    hub.syncAll();
                    call.resolve(syncInfoObject(hub));
                });
            } catch (android.content.ActivityNotFoundException e) {
                call.reject("There's no web browser on this phone to sign in with.", e);
            } catch (Exception e) {
                call.reject(e.getMessage() == null ? "Couldn't sign in to Nextcloud." : e.getMessage(), e);
            }
        }, "restock-nextcloud").start();
    }

    @PluginMethod
    public void syncNextcloudCancel(PluginCall call) {
        SyncHub.get(getContext()).cancelNextcloud();
        call.resolve();
    }

    // ---------- 0.9.2: the Restock server ----------

    // 0.15.0: joining a 0.9.3-style server (syncJoinServer) and handing a household to one
    // (syncHandOverServer) are gone: servers no longer keep such a household.

    // ---------- 0.9.4: a v3 server's house ----------

    private static java.util.Set<String> setFrom(PluginCall call, String key) {
        JSArray a = call.getArray(key, null);
        if (a == null) return null;
        java.util.Set<String> out = new java.util.LinkedHashSet<>();
        for (int i = 0; i < a.length(); i++) out.add(a.optString(i));
        return out;
    }

    /** A scanned Add a phone code, checked: what it is and what this phone is in now (nothing is sent but a health check). */
    @PluginMethod
    public void syncCheckServer(PluginCall call) {
        final String code = call.getString("code", "");
        new Thread(() -> {
            try {
                call.resolve(new JSObject(SyncHub.get(getContext()).checkServerCode(code).toString()));
            } catch (Exception e) {
                call.reject(e.getMessage() == null ? "That code couldn't be read." : e.getMessage(), e);
            }
        }, "restock-server-check").start();
    }

    /** Joins a v3 server's house: how "join", "bring" or "leave". Resolves the info plus { label, houseName }. */
    @PluginMethod
    public void syncJoinServer3(PluginCall call) {
        final String code = call.getString("code", "");
        final String how = call.getString("how", "join");
        new Thread(() -> {
            try {
                SyncHub hub = SyncHub.get(getContext());
                JSONObject gift = hub.joinServer3(code, how);
                hub.schedule();
                JSObject r = syncInfoObject(hub);
                r.put("label", gift.optString("label", null));
                JSONObject hh = gift.optJSONObject("household");
                r.put("houseName", hh == null ? null : hh.optString("name", null));
                // 0.9.4: "leave" found the household already lives on this server: it connected as a member instead.
                r.put("member", gift.optBoolean("member", false));
                call.resolve(r);
            } catch (ServerFolder.NotEmptyException e) {
                // The server already has a house: the screen offers leaving and joining instead.
                JSObject r = new JSObject();
                r.put("notEmpty", true);
                r.put("message", e.getMessage());
                call.resolve(r);
            } catch (Exception e) {
                call.reject(e.getMessage() == null ? "Couldn't join the Restock server." : e.getMessage(), e);
            }
        }, "restock-server-join3").start();
    }

    /** Joins the server that's now the household's owner, without a code, then syncs. */
    @PluginMethod
    public void syncJoinHouse(PluginCall call) {
        new Thread(() -> {
            try {
                SyncHub hub = SyncHub.get(getContext());
                hub.joinHouse();
                syncThread.execute(() -> {
                    hub.schedule();
                    hub.syncAll();
                    call.resolve(syncInfoObject(hub));
                });
            } catch (Exception e) {
                call.reject(e.getMessage() == null ? "Couldn't connect to the Restock server." : e.getMessage(), e);
            }
        }, "restock-house-join").start();
    }

    /** What this phone shares with its v3 server and what it calls it; takeBack: kinds to take off the server too. */
    @PluginMethod
    public void syncSetServer(PluginCall call) {
        final String label = call.getString("label");
        final java.util.Set<String> tabs = tabsFrom(call, "tabs");
        final Boolean receipts = call.getBoolean("receipts");
        final Boolean cards = call.getBoolean("cards");
        final java.util.Set<String> takeBack = setFrom(call, "takeBack");
        syncThread.execute(() -> {
            try {
                SyncHub hub = SyncHub.get(getContext());
                hub.setServerShares(label, tabs, receipts, cards, takeBack);
                call.resolve(syncInfoObject(hub));
            } catch (Exception e) {
                call.reject(e.getMessage(), e);
            }
        });
    }

    /** Phone-to-phone sync on the Wi-Fi, on or off. */
    @PluginMethod
    public void syncSetWifi(PluginCall call) {
        final boolean on = Boolean.TRUE.equals(call.getBoolean("on", true));
        syncThread.execute(() -> {
            try {
                SyncHub hub = SyncHub.get(getContext());
                hub.setWifi(on);
                if (on) SyncService.startIfWanted(getContext());
                else getContext().stopService(new Intent(getContext(), SyncService.class));
                call.resolve(syncInfoObject(hub));
            } catch (Exception e) {
                call.reject(e.getMessage(), e);
            }
        });
    }

    /** Stop using the Restock server. bringBack: its receipt photos come back onto this phone first. */
    @PluginMethod
    public void syncStopServer(PluginCall call) {
        final boolean bringBack = Boolean.TRUE.equals(call.getBoolean("bringBack", false));
        // 0.9.4: kinds to take off the server first ("keg", "pharmacy", "receipts", "cards"), as when turned off with the box ticked.
        final java.util.Set<String> takeBack = setFrom(call, "takeBack");
        syncThread.execute(() -> {
            try {
                SyncHub hub = SyncHub.get(getContext());
                // 0.9.4: in a server's house, leaving the server is leaving the house (nothing is deleted
                // there, unless this phone takes back what it shared).
                if ("3".equals(hub.engine.meta("server_api")) || (hub.paired() && hub.household.isHouse())) hub.leaveHouse(bringBack, takeBack);
                else hub.stopServer(bringBack);
                call.resolve(syncInfoObject(hub));
            } catch (Exception e) {
                call.reject(e.getMessage(), e);
            }
        });
    }

    /** A web page's code (scanned): what it asks for, { kind: "link" | "login", host }, before asking the person. */
    @PluginMethod
    public void syncWebCode(PluginCall call) {
        final String code = call.getString("code", "");
        syncThread.execute(() -> {
            try {
                call.resolve(new JSObject(SyncHub.get(getContext()).webCode(code).toString()));
            } catch (Exception e) {
                call.reject(e.getMessage(), e);
            }
        });
    }

    /** The person said yes: give that browser the household's server keys, sealed to it. */
    @PluginMethod
    public void syncWebApprove(PluginCall call) {
        final String code = call.getString("code", "");
        new Thread(() -> {
            try {
                call.resolve(new JSObject(SyncHub.get(getContext()).approveWeb(code).toString()));
            } catch (Exception e) {
                call.reject(e.getMessage() == null ? "Couldn't reach your Restock server." : e.getMessage(), e);
            }
        }, "restock-server-web").start();
    }

    /** A receipt photo kept on the Restock server, fetched to show (base64 JPEG; not saved on the phone). */
    @PluginMethod
    public void syncServerPhoto(PluginCall call) {
        final String path = call.getString("path", "");
        new Thread(() -> {
            try {
                byte[] b = SyncHub.get(getContext()).serverPhoto(path);
                JSObject o = new JSObject();
                o.put("data", android.util.Base64.encodeToString(b, android.util.Base64.NO_WRAP));
                call.resolve(o);
            } catch (Exception e) {
                call.reject(e.getMessage(), e);
            }
        }, "restock-server-photo").start();
    }

    /** Erase everything (0.8.2): forget the household on this phone and stop all background work. */
    @PluginMethod
    public void eraseNative(PluginCall call) {
        syncThread.execute(() -> {
            try {
                SyncHub hub = SyncHub.get(getContext());
                hub.stop();
                hub.cancelNextcloud();
                if (hub.ready()) hub.letGoOfServer();
                if (hub.ready()) hub.letGoOfRestockServer(false); // 0.9.2: off the Restock server's list
                if (hub.ready()) hub.household.forget(); // 0.9.1: the WebDAV or Nextcloud sign-in too
                // 0.9.1: and this phone's signing key, and the key store's key that sealed the secrets.
                if (hub.ready()) {
                    hub.engine.setMeta("my_priv", null);
                    hub.engine.setMeta("my_pub", null);
                    // 0.9.2: and the Restock server's keys and where its photos were.
                    hub.engine.setMeta("server_filekeys", null);
                    hub.engine.db.exec("DELETE FROM sync_meta WHERE key LIKE 'photo_off:%'");
                }
                hub.keystore.forgetKey();
                getContext().stopService(new Intent(getContext(), SyncService.class));
                WorkManager wm = WorkManager.getInstance(getContext());
                wm.cancelUniqueWork(SyncHub.WORK_NAME);
                wm.cancelUniqueWork(PriceCheckWorker.UNIQUE_NAME);
                wm.cancelUniqueWork(PriceCheckWorker.UNIQUE_NAME_B);
                wm.cancelUniqueWork(RecallWorker.UNIQUE_NAME);
            } catch (Exception e) {
                android.util.Log.w("Restock", "erase", e);
            }
            // 0.9.3: Home Assistant's token, and the key that sealed it.
            try {
                HomeAssistant.forget(getContext());
            } catch (Exception e) {
                android.util.Log.w("Restock", "erase Home Assistant token", e);
            }
            // 0.9.0: and what Restock keeps outside its database.
            eraseOutsideDatabase(getContext());
            call.resolve();
        });
    }

    /**
     * 0.9.0, Erase everything: the shops' cookies and site storage (so no shop account stays signed
     * in), everything in the cache folder (shared backups and spreadsheets, diagnostics, recordings,
     * a downloaded update), photos the camera saved for "Take a photo", and the home screen
     * widgets' copy of your deals and list. Each part on its own, so one failing doesn't stop the rest.
     */
    private void eraseOutsideDatabase(android.content.Context ctx) {
        // The shops' hidden pages first (so they can't set anything again), then the browser's data.
        // WebView wants these on the main thread; wait (a few seconds at most) for them to finish.
        StoreWeb.blankAll();
        // 0.9.1: and the cookies barcode lookups kept in memory (Net.jar).
        Net.forgetJars();
        final java.util.concurrent.CountDownLatch webDone = new java.util.concurrent.CountDownLatch(1);
        new android.os.Handler(android.os.Looper.getMainLooper()).post(() -> {
            try {
                android.webkit.WebStorage.getInstance().deleteAllData();
                // The browser's own download cache (shared by every WebView in Restock).
                if (getBridge() != null && getBridge().getWebView() != null) getBridge().getWebView().clearCache(true);
                final android.webkit.CookieManager cookies = android.webkit.CookieManager.getInstance();
                cookies.removeAllCookies(removed -> {
                    cookies.flush();
                    webDone.countDown();
                });
            } catch (Exception e) {
                android.util.Log.w("Restock", "erase web data", e);
                webDone.countDown();
            }
        });
        try {
            if (!webDone.await(5, TimeUnit.SECONDS)) android.util.Log.w("Restock", "erase: cookies still clearing");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
        try {
            // Everything in the cache folder except the browser's own (in use, and cleared above).
            java.io.File[] all = ctx.getCacheDir().listFiles();
            if (all != null) for (java.io.File f : all) {
                if (f.getName().startsWith("WebView") || f.getName().startsWith("org.chromium")) continue;
                deleteAll(f);
            }
        } catch (Exception e) {
            android.util.Log.w("Restock", "erase cache", e);
        }
        try {
            // Capacitor has the camera app save "Take a photo" pictures here (see res/xml/file_paths.xml).
            java.io.File pictures = ctx.getExternalFilesDir(android.os.Environment.DIRECTORY_PICTURES);
            java.io.File[] all = pictures == null ? null : pictures.listFiles();
            if (all != null) for (java.io.File f : all) deleteAll(f);
        } catch (Exception e) {
            android.util.Log.w("Restock", "erase photos", e);
        }
        try {
            // The widgets keep their own copy; empty it and redraw them ("Open Restock to fill this in").
            Widgets.saveFromApp(ctx, "{}");
        } catch (Exception e) {
            android.util.Log.w("Restock", "erase widgets", e);
        }
    }

    /** Deletes a file, or a folder and everything in it (a link is removed, not followed). */
    private static void deleteAll(java.io.File f) {
        if (f.isDirectory() && !java.nio.file.Files.isSymbolicLink(f.toPath())) {
            java.io.File[] inside = f.listFiles();
            if (inside != null) for (java.io.File g : inside) deleteAll(g);
        }
        if (!f.delete()) android.util.Log.w("Restock", "couldn't delete " + f.getName());
    }

    @PluginMethod
    public void syncDismissNotice(PluginCall call) {
        syncThread.execute(() -> {
            try {
                SyncHub.get(getContext()).engine.setMeta("notice", null);
                SyncHub.get(getContext()).engine.setMeta("clock_warn", null);
            } catch (Exception ignored) {
                // fine
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void syncLeave(PluginCall call) {
        syncThread.execute(() -> {
            try {
                SyncHub hub = SyncHub.get(getContext());
                boolean left = hub.leave();
                JSObject r = syncInfoObject(hub);
                r.put("left", left);
                call.resolve(r);
            } catch (Exception e) {
                call.reject(e.getMessage(), e);
            }
        });
    }

    private boolean backgroundRestricted() {
        try {
            if (android.os.Build.VERSION.SDK_INT < 28) return false;
            android.app.ActivityManager am = (android.app.ActivityManager) getContext().getSystemService(android.content.Context.ACTIVITY_SERVICE);
            return am != null && am.isBackgroundRestricted();
        } catch (Exception e) {
            return false;
        }
    }

    /** Android's "Allow Restock to always run in the background?" question. */
    @PluginMethod
    public void requestBatteryExemption(PluginCall call) {
        try {
            if (!SyncHub.get(getContext()).batteryExempt()) {
                // 0.15.1: the Google Play version opens Android's battery list (find Restock, choose
                // "Don't optimise"); Play doesn't allow the direct question for an app like this one.
                Intent i = !"play".equals(BuildConfig.CHANNEL)
                    ? new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getContext().getPackageName()))
                    : new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(i);
            }
            call.resolve();
        } catch (Exception e) {
            call.reject(e.getMessage(), e);
        }
    }

    /**
     * 0.10.7: "Search with Google Lens": hands one photo (a JPEG, base64) to the Google app, only
     * when the person taps the button. Resolves {opened:false} when the Google app isn't on the phone,
     * so the page can open Google Lens in the browser instead. The photo is written to Restock's cache
     * (lens/) and lent to the Google app for that one share; the folder is emptied each time.
     */
    @PluginMethod
    public void lensSearch(PluginCall call) {
        String b64 = call.getString("jpeg");
        if (b64 == null || b64.isEmpty()) {
            call.reject("No photo");
            return;
        }
        try {
            java.io.File dir = new java.io.File(getContext().getCacheDir(), "lens");
            if (dir.isDirectory()) {
                java.io.File[] old = dir.listFiles();
                if (old != null) for (java.io.File f : old) if (!f.delete()) f.deleteOnExit();
            } else if (!dir.mkdirs()) throw new java.io.IOException("Couldn't make the cache folder");
            java.io.File photo = new java.io.File(dir, "photo-" + System.currentTimeMillis() + ".jpg");
            try (java.io.FileOutputStream out = new java.io.FileOutputStream(photo)) {
                out.write(android.util.Base64.decode(b64, android.util.Base64.DEFAULT));
            }
            Uri uri = androidx.core.content.FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", photo);
            Intent i = new Intent(Intent.ACTION_SEND);
            i.setType("image/jpeg");
            i.putExtra(Intent.EXTRA_STREAM, uri);
            i.setPackage("com.google.android.googlequicksearchbox");
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            JSObject r = new JSObject();
            if (i.resolveActivity(getContext().getPackageManager()) == null) {
                if (!photo.delete()) photo.deleteOnExit();
                r.put("opened", false);
            } else {
                getContext().startActivity(i);
                r.put("opened", true);
            }
            call.resolve(r);
        } catch (Exception e) {
            call.reject(e.getMessage() != null ? e.getMessage() : e.toString());
        }
    }

    private static void consume(Intent intent) {
        if (intent == null) return;
        intent.removeExtra("restockAction");
        if (Intent.ACTION_SEND.equals(intent.getAction())) {
            intent.setAction(Intent.ACTION_MAIN);
            intent.removeExtra(Intent.EXTRA_TEXT);
        }
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        JSObject a = actionFrom(intent);
        consume(intent);
        if (a != null) notifyListeners("launchAction", a, true);
    }

    @PluginMethod
    public void takeLaunchAction(PluginCall call) {
        JSObject a = pendingAction != null ? pendingAction : new JSObject();
        pendingAction = null;
        call.resolve(a);
    }

    // ---------- 0.14.0: the Wi-Fi for the app's own screens (LanBridge; src/lib/handover.ts) ----------

    private final ExecutorService lanThread = Executors.newCachedThreadPool();
    private LanBridge lanBridge;

    private synchronized LanBridge lan() {
        if (lanBridge == null) {
            lanBridge = new LanBridge(new LanBridge.Events() {
                @Override
                public void message(String key, String conn, String from, byte[] data) {
                    JSObject e = new JSObject();
                    e.put("key", key);
                    e.put("conn", conn);
                    e.put("from", from);
                    e.put("data", android.util.Base64.encodeToString(data, android.util.Base64.NO_WRAP));
                    notifyListeners("lanMessage", e);
                }

                @Override
                public void ended(String key, String conn) {
                    JSObject e = new JSObject();
                    e.put("key", key);
                    e.put("conn", conn);
                    notifyListeners("lanEnded", e);
                }
            });
        }
        return lanBridge;
    }

    /** This phone's address on the Wi-Fi (nothing when it isn't on Wi-Fi or Ethernet). */
    @PluginMethod
    public void lanInfo(PluginCall call) {
        lanThread.execute(() -> {
            JSObject r = new JSObject();
            try {
                SyncHub hub = SyncHub.get(getContext());
                String ip = hub.onLan() ? hub.localIp() : null;
                if (ip != null) r.put("ip", ip);
            } catch (Exception ignored) {
                // no address
            }
            call.resolve(r);
        });
    }

    @PluginMethod
    public void lanDial(PluginCall call) {
        final String host = call.getString("host", "");
        final int port = call.getInt("port", 0);
        final int timeout = call.getInt("timeoutMs", 3000);
        lanThread.execute(() -> {
            try {
                if (!SyncHub.get(getContext()).onLan()) throw new java.io.IOException("This phone isn't on Wi-Fi.");
                JSObject r = new JSObject();
                r.put("id", lan().dial(host, port, timeout));
                call.resolve(r);
            } catch (Exception e) {
                call.reject(e.getMessage() == null ? "Couldn't connect." : e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void lanAsk(PluginCall call) {
        final String id = call.getString("id", "");
        final String data = call.getString("data", "");
        final int timeout = call.getInt("timeoutMs", 60000);
        lanThread.execute(() -> {
            try {
                byte[] answer = lan().ask(id, android.util.Base64.decode(data, android.util.Base64.DEFAULT), timeout);
                JSObject r = new JSObject();
                r.put("data", android.util.Base64.encodeToString(answer, android.util.Base64.NO_WRAP));
                call.resolve(r);
            } catch (Exception e) {
                call.reject(e.getMessage() == null ? "The other phone didn't answer." : e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void lanClose(PluginCall call) {
        lan().close(call.getString("id", ""));
        call.resolve();
    }

    @PluginMethod
    public void lanListen(PluginCall call) {
        final String key = call.getString("key", "send");
        lanThread.execute(() -> {
            try {
                if (!SyncHub.get(getContext()).onLan()) throw new java.io.IOException("This phone isn't on Wi-Fi.");
                JSObject r = new JSObject();
                r.put("port", lan().listen(key, null));
                call.resolve(r);
            } catch (Exception e) {
                call.reject(e.getMessage() == null ? "Restock couldn't start listening on this Wi-Fi." : e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void lanReply(PluginCall call) {
        String data = call.getString("data");
        lan().reply(call.getString("conn", ""), data == null ? null : android.util.Base64.decode(data, android.util.Base64.DEFAULT));
        call.resolve();
    }

    @PluginMethod
    public void lanStop(PluginCall call) {
        final String key = call.getString("key", "send");
        lanThread.execute(() -> {
            lan().stop(key);
            call.resolve();
        });
    }
}
