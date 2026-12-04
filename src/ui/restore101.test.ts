// 1.0.1: restoring from a backup leaves the names as they were unless "Tidy up item names" is turned on,
// and a server code in the backup isn't dropped when Open Restock is tapped after a restore from setup.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('./screens/Restore.tsx', import.meta.url), 'utf8');
const setup = readFileSync(new URL('./screens/Setup.tsx', import.meta.url), 'utf8');

describe('Restore: Tidy up item names', () => {
  it('starts off', () => {
    expect(src).toMatch(/const \[tidy, setTidy\] = useState\(false\);/);
  });
  it('renames nothing while it is off', () => {
    expect(src).toMatch(/const renaming = tidy && /);
  });
});

describe('Restore from setup: the server code', () => {
  it('Open Restock joins the server with it', () => {
    const open = setup.slice(setup.indexOf("'Open Restock and join the server'") - 900, setup.indexOf("'Open Restock and join the server'"));
    expect(open).toMatch(/takePendingJoin\(\)/);
    expect(open).toMatch(/nav\.push\(\{ name: 'restockServer', code, fromSetup: true \}\)/);
  });
});
