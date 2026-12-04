// @vitest-environment jsdom
// 1.0.0: a shop's page. The cart button on a "Wait for a better special" card did nothing (only the
// real specials were looked in), so everything from the first one down looked broken.
import { beforeEach, describe, expect, test } from 'vitest';
import { addGroup, addProduct, addReading, allListEntries, nowIso } from '../../lib/db';
import { freshData, screen, show, tap, waitFor } from '../../test/screen';
import { ShopCatalogueScreen } from './ShopCatalogue';

beforeEach(() => freshData({ empty: true }));

const day = (d: number) => new Date(Date.now() - d * 86400_000).toISOString();

async function shapes() {
  await addProduct({ id: 'sh', chain: 'woolworths', name: "Arnott's Shapes Cheese & Bacon 180g", size: '180g', storeProductId: '123', createdAt: nowIso() });
  await addGroup({ id: 'g-shapes', name: 'Shapes', usualProductId: 'sh', sameProductIds: [], altProductIds: [], alertLevel: 'good', createdAt: nowIso() });
  for (const [d, price, isSpecial] of [
    [60, 4, false],
    [40, 2.4, true],
    [30, 4, false],
    [20, 4, false],
    [10, 4, false],
  ] as const)
    await addReading({ productId: 'sh', date: day(d), price, isSpecial, memberOnly: false, source: 'auto' });
  await addReading({ productId: 'sh', date: new Date().toISOString(), price: 2.8, wasPrice: 4, isSpecial: true, memberOnly: false, source: 'auto' });
}

describe("a shop's specials page", () => {
  test('a Wait for a better special card shows its saving, and its cart button adds it, kept at that shop', async () => {
    await shapes();
    await show(<ShopCatalogueScreen chain="woolworths" />, 'home');
    await waitFor(() => expect(document.body.textContent).toContain('Wait for a better special'));
    expect(document.body.textContent).toContain('Save $1.20');
    await tap(/Add Arnott's Shapes Cheese & Bacon 180g to your shopping list/);
    await waitFor(async () => expect((await allListEntries()).length).toBe(1));
    const [line] = await allListEntries();
    expect(line.groupId).toBe('g-shapes');
    expect(line.chain).toBe('woolworths');
    expect(line.product?.storeProductId).toBe('123');
  });
  test('its sheet says what the shop says it was, and the lowest lately', async () => {
    await shapes();
    await show(<ShopCatalogueScreen chain="woolworths" />, 'home');
    await tap(/Arnott's Shapes Cheese & Bacon 180g, \$2\.80\. Details/);
    expect(await screen.findByText('Lowest lately')).toBeTruthy();
    expect(document.body.textContent).toContain('$2.40');
    expect(document.body.textContent).toContain('Woolworths says it was');
  });
});
