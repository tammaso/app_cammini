// Un cammino diviso in sottocammini («Il cammino di Mosè»: «In Egitto» e «L'Esodo»): la pagina del padre ha il titolo, la
// descrizione e la tendina per scegliere; il sottocammino porta tappe, legenda ed epoche. I cammini di oggi possono non
// averne: si cambia l'indice che arriva alla pagina e le due parti sono il primo cammino pubblicato, con un altro nome.
import type { Page } from '@playwright/test';
import type { Indice } from '../condiviso/cammino.ts';
import { datiCammino, expect, indice, test } from './portale.ts';

const PADRE = { id: 'mose-prova', titolo: 'Il cammino di Mosè', globo: { luogo: 'Tra Africa e Asia', testo: 'Dal Nilo al monte Nebo.' } };
const PARTI = ['In Egitto', "L'Esodo"];
const vero = indice.cammini[0];
// la prima parte è il cammino vero, le altre rispondono con i suoi file
async function dividi(page: Page, parti = PARTI) {
  const cammini = parti.map((titolo, i) => ({ id: i ? `parte-${i + 1}` : vero.id, titolo, sottotitolo: null, padre: PADRE.id }));
  const altro = { id: 'altro', titolo: 'Il cammino di Paolo', sottotitolo: null };
  await page.route('**/cammini/indice.json', (r) => r.fulfill({ json: { ...indice, cammini: [...cammini, altro], padri: [PADRE] } satisfies Indice }));
  const { cammino, cartine } = datiCammino(vero.id);
  for (const c of cammini) {
    await page.route(`**/cammini/${c.id}/cammino.json`, (r) => r.fulfill({ json: { ...cammino, id: c.id, titolo: c.titolo, globo: PADRE.globo } }));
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
