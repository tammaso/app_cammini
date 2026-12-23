// Un cammino diviso in sottocammini («Il cammino di Mosè»: «In Egitto» e «L'Esodo»): la pagina del padre ha il titolo, la
// descrizione e la tendina per scegliere; il sottocammino porta tappe, legenda ed epoche. I cammini di oggi possono non
// averne: si cambia l'indice che arriva alla pagina e le due parti sono il primo cammino pubblicato, con un altro nome.
import type { Page } from '@playwright/test';
import type { Cammino, Indice } from '../condiviso/cammino.ts';
import { agganciaLaCarta, datiCammino, expect, indice, test } from './portale.ts';

const PADRE = { id: 'mose-prova', titolo: 'Il cammino di Mosè', globo: { luogo: 'Tra Africa e Asia', testo: 'Dal Nilo al monte Nebo.' } };
const PARTI = ['In Egitto', "L'Esodo"];
const vero = indice.cammini[0];
// la prima parte è il cammino vero, le altre rispondono con i suoi file (o con quelli cambiati da cambiaAltre)
async function dividi(page: Page, parti = PARTI, cambiaAltre?: (c: Cammino) => void) {
  const cammini = parti.map((titolo, i) => ({ id: i ? `parte-${i + 1}` : vero.id, titolo, sottotitolo: null, padre: PADRE.id }));
  const altro = { id: 'altro', titolo: 'Il cammino di Paolo', sottotitolo: null };
  await page.route('**/cammini/indice.json', (r) => r.fulfill({ json: { ...indice, cammini: [...cammini, altro], padri: [PADRE] } satisfies Indice }));
  const { cammino, cartine } = datiCammino(vero.id);
  for (const c of cammini) {
    const dati = structuredClone({ ...cammino, id: c.id, titolo: c.titolo, globo: PADRE.globo });
    if (c.id !== vero.id) cambiaAltre?.(dati);
    await page.route(`**/cammini/${c.id}/cammino.json`, (r) => r.fulfill({ json: dati }));
    for (const e of cammino.epoche) await page.route(`**/cammini/${c.id}/${e.cartina}`, (r) => r.fulfill({ json: cartine[e.id] }));
  }
}

test('la pagina del padre ha titolo, descrizione e tendina; scegliendo arrivano tappe, legenda ed epoche', async ({ portale, page }) => {
  await dividi(page);
  await portale.apri({ indirizzo: PADRE.id });
  const { cammino, pulsanti } = portale.dati;
  const tendina = page.locator('.percorsi summary'), voci = page.locator('.percorsi li a');
  await expect(page).toHaveTitle(PADRE.titolo);
  await expect(page.locator('#titolo-cammino')).toHaveText(PADRE.titolo);
  await expect(page.locator('#where')).toContainText(PADRE.globo.luogo);
  await expect(page.locator('#text')).toHaveText(PADRE.globo.testo);
  await expect(tendina).toHaveText('Scegli il percorso');
  // in ordine: descrizione, tendina e, scelto il percorso, i pulsanti
  const y = async (selettore: string) => (await page.locator(selettore).boundingBox())!.y;
  expect(await y('.percorsi')).toBeGreaterThan(await y('#text'));
  // niente che appartenga a un percorso
  for (const parte of ['.nav', '.tappe', '#polbox']) await expect(page.locator(parte)).toBeHidden();
  await expect(page.locator('.pin')).toHaveCount(0);
  await tendina.click();
  await expect(voci).toHaveText(PARTI);
  await expect(page.locator('.percorsi [aria-current]')).toHaveCount(0);
  await voci.nth(1).click();
  await expect(page).toHaveURL(/\?cammino=parte-2$/);
  await expect(tendina).toHaveText(PARTI[1]);
  await expect(page.locator('#titolo-cammino')).toHaveText(PADRE.titolo);
  await expect(page.locator('#text')).toHaveText(PADRE.globo.testo); // la descrizione resta
  expect(await y('.percorsi')).toBeGreaterThan(await y('#text'));
  expect(await y('.nav')).toBeGreaterThan(await y('.percorsi'));
  await expect(page.locator('#stops button')).toHaveCount(cammino.tappe.length);
  await expect(portale.legenda.locator('.seg button')).toHaveText(pulsanti);
  await expect(page.locator('#vedi')).toBeEnabled();
  await portale.attendi();
  await portale.vediCammino();
  await expect(page.locator('#text')).toHaveText(cammino.panoramica.testo);
});

test('senza indirizzo, se il primo cammino è una parte si apre il suo padre', async ({ portale, page }) => {
  test.skip(!!vero.padre, 'il primo cammino pubblicato è già un sottocammino');
  await dividi(page);
  await portale.apri();
  await expect(page.locator('#text')).toHaveText(PADRE.globo.testo);
  await expect(page.locator('.percorsi summary')).toHaveText('Scegli il percorso');
});

test('la tendina porta da un sottocammino all\'altro', async ({ portale, page }) => {
  await dividi(page);
  await portale.apri({ cammino: vero.id });
  const tendina = page.locator('.percorsi summary'), voci = page.locator('.percorsi li a');
  await expect(page.locator('#titolo-cammino')).toHaveText(PADRE.titolo);
  await expect(page).toHaveTitle(`${PARTI[0]} · ${PADRE.titolo}`);
  await expect(tendina).toHaveText(PARTI[0]);
  await expect(voci.first()).toBeHidden();
  await tendina.click();
  await expect(voci).toHaveText(PARTI); // solo le parti di questo padre, nell'ordine dell'indice
  await expect(voci.nth(0)).toHaveAttribute('aria-current', 'page');
  // si vede tutta: dentro il pannello, sopra il testo
  const riquadro = (await voci.nth(1).boundingBox())!;
  expect(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('.percorsi') != null, [riquadro.x + riquadro.width / 2, riquadro.y + riquadro.height / 2])).toBe(true);
  // Esc e un clic fuori la chiudono senza cambiare pagina
  await page.keyboard.press('Escape');
  await expect(voci.first()).toBeHidden();
  await expect(tendina).toBeFocused();
  await tendina.click();
  await page.locator('#titolo-cammino').click();
  await expect(voci.first()).toBeHidden();
  // con la tastiera: si apre, si scende alla seconda voce, si sceglie
  await tendina.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(voci.nth(1)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\?cammino=parte-2$/);
  await expect(page.locator('#titolo-cammino')).toHaveText(PADRE.titolo);
  await expect(tendina).toHaveText(PARTI[1]);
  await page.goBack();
  await expect(tendina).toHaveText(PARTI[0]);
  await portale.attendi();
});

// Il secondo percorso è diverso in tutto: tre tappe con un altro nome, un'altra epoca, un'altra etichetta, senza frecce.
// Passando dall'uno all'altro non deve restare niente di quello di prima.
const DIVERSO = (c: Cammino) => {
  c.nome = 'Percorso di prova';
  c.tappe = c.tappe.slice(-3).map((t, i) => ({ ...t, nome: `Prova ${i + 1}`, breve: `Prova ${i + 1}`, breveOggi: undefined }));
  delete c.ritorno;
  c.epoche = c.epoche.slice(0, 1).map((e) => ({ ...e, id: 'prova', pulsante: '1250 a.C.', anno: -1250 }));
  c.etichette = [{ tipo: 'regione', testo: 'Regione di prova', coordinate: [30, 25] }];
  c.frecce = [];
};
const segna = (page: Page) => page.evaluate(() => { (window as any).__stessaPagina = true; });
const stessaPagina = (page: Page) => page.evaluate(() => (window as any).__stessaPagina === true);
const centro = (page: Page) => page.evaluate(() => { const m = (window as any).__mappa, c = m.getCenter(); return [c.lng, c.lat, m.getZoom()]; });
// ciò che sulla pagina e sulla carta appartiene a un percorso
const tracce = (page: Page) => page.evaluate(() => {
  const m = (window as any).__mappa, s = m.getStyle(), testi = (q: string) => [...document.querySelectorAll(q)].map((e) => e.textContent);
  return {
    tappe: testi('#stops button span:nth-child(2)'), segnaposto: testi('.pin .pl'), epoche: testi('.polbox .seg button'), legenda: testi('#leg .testo'),
    etichette: testi('.maplibregl-marker.geo-label'), livelli: s.layers.map((l: any) => l.id), sorgenti: Object.keys(s.sources).sort(),
    tratti: s.sources.route.data.features.length, frecce: s.sources.frecce.data.features.length, stati: JSON.stringify(m.getPaintProperty('stati-fill', 'fill-color'))
  };
});

test('cambiando percorso la pagina non si ricarica, il globo resta fermo e non resta niente del percorso di prima', async ({ portale, page }) => {
  await dividi(page, PARTI, DIVERSO);
  await portale.apri({ indirizzo: PADRE.id });
  const { cammino } = portale.dati;
  const tendina = page.locator('.percorsi summary'), voci = page.locator('.percorsi li a');
  const scegli = async (i: number) => { await tendina.click(); await voci.nth(i).click(); await expect(tendina).toHaveText(PARTI[i]); await portale.attendi(); };
  await segna(page);
  const vuoto = await tracce(page), globo = await centro(page);

  await scegli(0);
  const primo = await tracce(page);
  expect(primo.tappe).toEqual(cammino.tappe.map((t) => t.nome));
  expect(primo.tratti).toBeGreaterThanOrEqual(cammino.tappe.length - 1);
  expect(await centro(page)).toEqual(globo);
  await expect(tendina).toBeFocused();
  await expect(voci.first()).toBeHidden();

  await scegli(1);
  const secondo = await tracce(page);
  expect(await centro(page)).toEqual(globo);
  expect(secondo.tappe).toEqual(['Prova 1', 'Prova 2', 'Prova 3']);
  expect(secondo.segnaposto).toEqual(['Prova 1', 'Prova 2', 'Prova 3']);
  expect(secondo.epoche).toEqual(['1250 a.C.', 'Oggi']);
  expect(secondo.legenda[0]).toBe('Percorso di prova');
  expect(secondo.etichette).toEqual(['Regione di prova']);
  expect([secondo.tratti, secondo.frecce]).toEqual([2, 0]);
  expect(secondo.livelli.filter((l) => l.startsWith('cartina-')).every((l) => l.startsWith('cartina-prova'))).toBe(true);
  expect(secondo.sorgenti.filter((l) => l.startsWith('cartina-'))).toEqual(['cartina-prova', 'cartina-prova-alone']);

  // il percorso funziona per intero: panoramica, epoca storica, una tappa con il fumetto e la scheda
  await portale.vediCammino();
  await portale.epoca('1250 a.C.');
  await expect.poll(async () => (await portale.nomiVisibili()).some((n) => n.classi.includes('antico'))).toBe(true);
  await portale.successiva();
  await expect(page.locator('#kicker')).toHaveText('Tappa 1 di 3');
  await expect(portale.fumetto).toContainText('Prova 1');

  // da una tappa all'altro percorso: si torna al globo, senza fumetto, con le tappe da percorrere
  await scegli(0);
  await expect(portale.fumetto).toHaveCount(0);
  await expect(page.locator('#text')).toHaveText(PADRE.globo.testo);
  await expect(page.locator('#map')).toHaveClass(/hide-pins/);
  await expect(page.locator('.pin.visited, .pin.current')).toHaveCount(0);
  expect(await tracce(page)).toEqual(primo); // identico alla prima volta: niente doppioni

  // «Indietro» ripercorre le scelte fino alla pagina del padre, «Avanti» ritorna; sempre la stessa pagina
  await page.goBack();
  await expect(tendina).toHaveText(PARTI[1]);
  expect(await tracce(page)).toEqual(secondo);
  await page.goBack();
  await expect(tendina).toHaveText(PARTI[0]);
  await page.goBack();
  await expect(tendina).toHaveText('Scegli il percorso');
  await expect(page).toHaveTitle(PADRE.titolo);
  for (const parte of ['.nav', '.tappe', '#polbox']) await expect(page.locator(parte)).toBeHidden();
  expect(await tracce(page)).toEqual(vuoto);
  await page.goForward();
  await expect(tendina).toHaveText(PARTI[0]);
  expect(await stessaPagina(page)).toBe(true);

  // l'indirizzo del percorso scelto vale anche ricaricando
  await page.reload();
  await expect(tendina).toHaveText(PARTI[0]);
  await expect(page.locator('#stops button')).toHaveCount(cammino.tappe.length);
});

test.describe('con le animazioni', () => {
  test.use({ contextOptions: { reducedMotion: 'no-preference' } });
  // il fumetto compare 2,3 secondi dopo il clic, alla fine del volo: non deve prendere il fuoco e chiudere la tendina
  test('la tendina aperta mentre arriva il fumetto della tappa resta aperta', async ({ portale, page }) => {
    await dividi(page);
    // non portale.apri: aspetta una carta ferma, e con le animazioni il globo gira sempre
    await page.addInitScript(agganciaLaCarta);
    await page.goto(`cammino.html?cammino=${vero.id}`);
    await page.waitForFunction(() => (window as any).__mappa?.loaded());
    await page.locator('#stops button').first().click();
    await page.locator('.percorsi summary').click();
    await expect(page.locator('.percorsi li a').first()).toBeVisible();
    await expect(portale.fumetto).toHaveCount(0); // non ancora
    await expect(portale.fumetto).toBeVisible();
    await expect(page.locator('.percorsi summary')).toBeFocused();
    await expect(page.locator('.percorsi li a').first()).toBeVisible();
  });
});

test('scegliendo in fretta due percorsi vale l\'ultimo, anche se il primo arriva dopo', async ({ portale, page }) => {
  await dividi(page, PARTI, DIVERSO);
  await portale.apri({ indirizzo: PADRE.id });
  // i dati del secondo percorso arrivano in ritardo
  let libera = () => {};
  const attesa = new Promise<void>((r) => { libera = r; });
  await page.route('**/cammini/parte-2/cammino.json', async (r) => { await attesa; await r.fallback(); });
  const tendina = page.locator('.percorsi summary'), voci = page.locator('.percorsi li a');
  await tendina.click(); await voci.nth(1).click();
  await tendina.click(); await voci.nth(0).click();
  await expect(tendina).toHaveText(PARTI[0]);
  const arrivato = page.waitForResponse('**/cammini/parte-2/cammino.json');
  libera();
  await arrivato;
  await portale.attendi();
  await expect(tendina).toHaveText(PARTI[0]);
  await expect(page.locator('#stops button')).toHaveCount(portale.dati.cammino.tappe.length);
  await expect(page).toHaveURL(new RegExp(`\\?cammino=${vero.id}$`));
});

test('se un percorso non si legge, la pagina lo dice', async ({ portale, page }) => {
  await dividi(page);
  await portale.apri({ indirizzo: PADRE.id });
  await page.route('**/cammini/parte-2/cammino.json', (r) => r.fulfill({ status: 404, body: '' }));
  await page.locator('.percorsi summary').click();
  await page.locator('.percorsi li a').nth(1).click();
  await expect(page.locator('#titolo-cammino')).toHaveText('Cammino non trovato');
  portale.errori.length = 0; // errori voluti da questa prova
});

test('con una parte sola non c\'è la tendina: l\'indirizzo del padre apre direttamente quella', async ({ portale, page }) => {
  await dividi(page, PARTI.slice(0, 1));
  for (const indirizzo of [PADRE.id, vero.id]) {
    await portale.apri({ indirizzo });
    await expect(page.locator('#titolo-cammino')).toHaveText(PADRE.titolo);
    await expect(page.locator('.percorso-unico')).toHaveText(PARTI[0]);
    await expect(page.locator('.percorsi')).toHaveCount(0);
    await expect(page.locator('#text')).toHaveText(PADRE.globo.testo);
    await expect(page.locator('#stops button')).toHaveCount(portale.dati.cammino.tappe.length);
    await expect(portale.legenda).toBeVisible();
    await expect(page.locator('#vedi')).toBeEnabled();
  }
});

test('un cammino a sé non ha la tendina', async ({ portale, page }) => {
  const daSoli = indice.cammini.find((c) => !c.padre);
  test.skip(!daSoli, 'tutti i cammini pubblicati fanno parte di un padre');
  await portale.apri({ cammino: daSoli!.id });
  await expect(page.locator('#titolo-cammino')).toHaveText(daSoli!.titolo);
  await expect(page.locator('#sottocammini')).toBeHidden();
});

test('un cammino ancora senza tappe resta sul globo', async ({ portale, page }) => {
  await portale.apri({ cambiaDati: (c) => { c.tappe = []; delete c.ritorno; } });
  await expect(page.locator('#text')).toHaveText(portale.dati.cammino.globo.testo);
  await expect(page.locator('#vedi')).toBeDisabled();
  await expect(page.locator('#next')).toBeDisabled();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#map')).toHaveClass(/hide-pins/);
});

test.describe('sul telefono e con i caratteri molto grandi', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test('la tendina sta nella larghezza del pannello', async ({ portale, page }) => {
    await dividi(page, ['In Egitto', "L'Esodo, dal mar Rosso al monte Nebo"]);
    await portale.apri({ indirizzo: PADRE.id });
    for (const grande of [false, true]) {
      if (grande) {
        await page.locator('#apri-accessibilita').click();
        await page.locator('#acc-scala label').nth(3).click();
        await page.locator('#preferenze [data-chiudi]').click();
      }
      await page.locator('.percorsi summary').click();
      await expect(page.locator('.percorsi li a').last()).toBeInViewport({ ratio: 1 }); // aprendola si vede tutta
      for (const v of await page.locator('.percorsi li a').all()) {
        await v.scrollIntoViewIfNeeded();
        const r = (await v.boundingBox())!;
        expect(r.x).toBeGreaterThanOrEqual(0);
        expect(r.x + r.width).toBeLessThanOrEqual(390);
        expect(r.height).toBeGreaterThanOrEqual(40);
      }
      await page.keyboard.press('Escape');
    }
  });
});
