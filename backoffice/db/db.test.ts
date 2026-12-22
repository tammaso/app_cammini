// Prove del database e della pubblicazione, su un database in memoria.
// Uso: npm test
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { apriDatabase } from './connessione.ts';
import { applicaMigrazioni } from './migra.ts';
import {
  aggiornaCammino, aggiornaPadre, aggiornaTappa, creaCammino, creaPadre, creaTappa, elencaCammini, elencaTappe, eliminaCammino, eliminaPadre, eliminaTappa,
  leggiCammino, leggiPadre, leggiTappa, salvaTappaDalModulo, spostaTappa, validaCammino, validaPadre,
} from '../src/lib/server/cammini.ts';

const CARTELLA_MIGRAZIONI = fileURLToPath(new URL('migrazioni', import.meta.url));
import { importaCartina, proponiSpilliDellaCartina, salvaPunti } from '../src/lib/server/cartine.ts';
import { creaLuogo, eliminaLuogo } from '../src/lib/server/luoghi.ts';
import { componiCammino, confrontaCammini, preparaAnteprima, pubblicaAnteprima, pubblicaPortale, statoAnteprima, statoPubblicazione } from '../src/lib/server/pubblicazione.ts';
import { creaCartina, generaCartina } from '../src/lib/server/importazione-svg.ts';
import { passiDelCammino } from '../src/lib/server/passi.ts';
import { aggiornaMetadati, caricaImmagine } from '../src/lib/server/immagini.ts';
import { PESO_MASSIMO_MB } from '../src/lib/immagini.ts';
import sharp from 'sharp';
import { eliminaNome, leggiNomi, modificaNome, ripristinaNome, spostaNome } from '../src/lib/server/ritocchi.ts';
import { gruppiDiTesto, type Disegno, type Testo } from '../src/lib/disegno.ts';
import type { Cartina } from '../../condiviso/cammino.ts';

function databaseDiProva() {
  const db = apriDatabase(':memory:');
  applicaMigrazioni(db);
  const luogo = (nome: string, lng: number, lat: number) => {
    const esito = creaLuogo(db, { nome, nomeAntico: null, nomeAttuale: null, altriNomi: [], lat, lng, tipo: 'citta', certezza: 'certa', nota: null });
    assert.ok(esito.ok);
    return esito.id;
  };
  const a = luogo('Alfa', 10, 40), b = luogo('Beta', 11, 41), c = luogo('Gamma', 12, 42);
  const cammino = creaCammino(db, {
    slug: 'prova', titolo: 'Il cammino di prova', nome: 'Cammino di prova', sottotitolo: null, globoLuogo: null,
    globoTesto: 'Globo', panoramicaTesto: 'Panoramica', etichette: [], ordine: 0, stato: 'bozza',
  });
  assert.ok(cammino.ok);
  const tappa = (nome: string, luogoId: number) => creaTappa(db, cammino.id, {
    nome, breve: nome, breveOggi: null, luogoId, luogoAttuale: null, riferimento: null, testo: `Testo di ${nome}`, approfondimento: null, immagini: [], secondaria: false,
  });
  const tappe = [tappa('Alfa', a), tappa('Beta', b), tappa('Gamma', c)];
  // tracciati che partono dalla tappa precedente e arrivano alla successiva
  db.prepare('UPDATE tappe SET tracciato = ? WHERE id = ?').run(JSON.stringify([[10, 40], [10.5, 40.6], [11, 41]]), tappe[1]);
  db.prepare('UPDATE tappe SET tracciato = ? WHERE id = ?').run(JSON.stringify([[11, 41], [11.5, 41.4], [12, 42]]), tappe[2]);
  return { db, camminoId: cammino.id, tappe, luoghi: { a, b, c } };
}

test('il cammino si compone nel formato del portale, con i tracciati', () => {
  const { db, camminoId } = databaseDiProva();
  const { cammino, avvisi } = componiCammino(db, camminoId, '2026-01-01T00:00:00Z');
  assert.deepEqual(avvisi, []);
  assert.equal(cammino.id, 'prova');
  assert.deepEqual(cammino.tappe.map((t) => t.coordinate), [[10, 40], [11, 41], [12, 42]]);
  assert.equal(cammino.tappe[0].tracciato, null);
  assert.equal(cammino.tappe[2].tracciato?.length, 3);
});

test("la galleria della scheda si pubblica nell'ordine scelto, con le miniature e l'avviso per i crediti mancanti", () => {
  const { db, camminoId, tappe, luoghi } = databaseDiProva();
  const immagine = (sha: string, alt: string, crediti: string | null, didascalia: string | null) => Number(db.prepare(
    `INSERT INTO immagini (file, sha256, larghezza, altezza, alt, crediti, didascalia) VALUES (?, ?, 800, 600, ?, ?, ?)`,
  ).run(`originali/${sha}.jpg`, sha, alt, crediti, didascalia).lastInsertRowid);
  const uno = immagine('a'.repeat(64), 'Ziqqurat', 'Foto A', 'La ziqqurat di Ur');
  const due = immagine('b'.repeat(64), 'Scavi', null, null);
  const scheda = { nome: 'Alfa', breve: 'Alfa', breveOggi: null, luogoId: luoghi.a, luogoAttuale: null, riferimento: null, testo: 'Testo di Alfa', approfondimento: null, secondaria: false };
  aggiornaTappa(db, tappe[0], { ...scheda, immagini: [due, uno] });
  aggiornaTappa(db, tappe[1], { ...scheda, nome: 'Beta', breve: 'Beta', luogoId: luoghi.b, immagini: [uno] });
  assert.deepEqual(leggiTappa(db, tappe[0])?.immagini, [due, uno]);
  assert.deepEqual(elencaTappe(db, camminoId).map((t) => t.immagini), [2, 1, 0]);

  const { cammino, immagini, avvisi } = componiCammino(db, camminoId);
  assert.deepEqual(cammino.tappe[0].immagini.map((i) => [i.alt, i.didascalia]), [['Scavi', null], ['Ziqqurat', 'La ziqqurat di Ur']]);
  assert.equal(cammino.tappe[1].immagini[0].src, 'immagini/aaaaaaaaaaaa.webp');
  assert.equal(cammino.tappe[1].immagini[0].miniatura, 'immagini/aaaaaaaaaaaa-mini.webp');
  assert.deepEqual(cammino.tappe[2].immagini, []);
  // ogni immagine si pubblica una volta sola, grande e piccola, anche se due tappe la usano
  assert.equal(immagini.length, 4);
  assert.equal(avvisi.length, 1);
  assert.match(avvisi[0], /Tappa 1 \(Alfa\).*«Scavi».*crediti/);

  // eliminando la tappa se ne va anche la sua galleria, non le immagini dell'archivio
  eliminaTappa(db, tappe[0]);
  assert.equal(Number(db.prepare('SELECT count(*) AS n FROM tappe_immagini').get()!.n), 1);
  assert.equal(Number(db.prepare('SELECT count(*) AS n FROM immagini').get()!.n), 2);
});

test("la migrazione 007 porta l'immagine di ogni tappa nella sua galleria", () => {
  // database fermo alla migrazione 006, con una tappa che ha l'immagine nella vecchia colonna
  const prima = mkdtempSync(join(tmpdir(), 'migrazioni-'));
  for (const nome of readdirSync(CARTELLA_MIGRAZIONI).filter((n) => n < '007')) copyFileSync(join(CARTELLA_MIGRAZIONI, nome), join(prima, nome));
  const db = apriDatabase(':memory:');
  applicaMigrazioni(db, prima);
  rmSync(prima, { recursive: true });
  db.exec(`INSERT INTO luoghi (id, nome, lat, lng, tipo, certezza) VALUES (1, 'Ur', 30.96, 46.1, 'citta', 'certa');
    INSERT INTO immagini (id, file, sha256, larghezza, altezza, alt) VALUES (5, 'originali/x.jpg', 'x', 10, 10, 'Ur');
    INSERT INTO cammini (id, slug, titolo, nome) VALUES (1, 'abramo', 'Il cammino di Abramo', 'Cammino di Abramo');
    INSERT INTO tappe (id, cammino_id, posizione, nome, breve, breve_oggi, luogo_id, testo, immagine_id)
      VALUES (7, 1, 0, 'Ur dei Caldei', 'Ur', 'Tell el-Muqayyar', 1, 'Testo', 5), (8, 1, 1, 'Carran', 'Carran', NULL, 1, 'Testo', NULL);
    UPDATE cammini SET ritorno_tappa_id = 7 WHERE id = 1;`);
  applicaMigrazioni(db);
  assert.deepEqual(leggiTappa(db, 7)?.immagini, [5]);
  assert.equal(leggiTappa(db, 7)?.breveOggi, 'Tell el-Muqayyar');
  assert.deepEqual(leggiTappa(db, 8)?.immagini, []);
  assert.ok(!db.prepare('PRAGMA table_info(tappe)').all().some((c) => c.name === 'immagine_id'));
  // le chiavi esterne verso le tappe funzionano ancora: il ritorno si azzera, la galleria se ne va
  db.exec('DELETE FROM tappe WHERE id = 7');
  assert.equal(db.prepare('SELECT ritorno_tappa_id FROM cammini WHERE id = 1').get()!.ritorno_tappa_id, null);
  assert.equal(Number(db.prepare('SELECT count(*) AS n FROM tappe_immagini').get()!.n), 0);
});

test('spostando le tappe, i tracciati che non tornano diventano linee dritte, con un avviso', () => {
  const { db, camminoId, tappe } = databaseDiProva();
  spostaTappa(db, tappe[2], -1); // Gamma prima di Beta
  assert.deepEqual(elencaTappe(db, camminoId).map((t) => t.nome), ['Alfa', 'Gamma', 'Beta']);
  const { cammino, avvisi } = componiCammino(db, camminoId);
  assert.equal(avvisi.length, 2);
  assert.equal(cammino.tappe[1].tracciato, null);
  spostaTappa(db, tappe[2], 1); // e di nuovo al suo posto
  assert.deepEqual(componiCammino(db, camminoId).avvisi, []);
});

test("eliminando una tappa le successive scalano, e un luogo usato non si elimina", () => {
  const { db, camminoId, tappe, luoghi } = databaseDiProva();
  assert.equal(eliminaLuogo(db, luoghi.b).ok, false);
  eliminaTappa(db, tappe[1]);
  assert.deepEqual(elencaTappe(db, camminoId).map((t) => [t.posizione, t.nome]), [[0, 'Alfa'], [1, 'Gamma']]);
  assert.equal(eliminaLuogo(db, luoghi.b).ok, true);
});

test("si pubblica dall'anteprima: prima non tocca il portale, poi il portale diventa proprio l'anteprima", async () => {
  const { db, tappe, luoghi } = databaseDiProva();
  const radice = mkdtempSync(join(tmpdir(), 'anteprima-'));
  const cartelle = { cartella: join(radice, 'anteprima'), portale: join(radice, 'portale') };
  try {
    const prima = await preparaAnteprima(db, cartelle);
    assert.deepEqual(prima.differenze.map((d) => [d.slug, d.esito]), [['prova', 'nuovo']]);
    assert.match(readFileSync(join(cartelle.cartella, 'cammino.html'), 'utf8'), /Anteprima: non ancora pubblicata/);
    assert.ok(existsSync(join(cartelle.cartella, 'dati', 'mondo.js')));
    assert.ok(!existsSync(cartelle.portale), "l'anteprima non tocca il portale");

    await pubblicaAnteprima(db, cartelle);
    assert.ok(existsSync(join(cartelle.portale, 'prova', 'cammino.json')));
    assert.deepEqual((await statoAnteprima(db, cartelle))!.differenze.map((d) => d.esito), ['uguale']);

    // una tappa cambiata: l'anteprima lo dice, il portale resta com'era finché non si pubblica
    aggiornaTappa(db, tappe[1], {
      nome: 'Beta', breve: 'Beta', breveOggi: null, luogoId: luoghi.b, luogoAttuale: null, riferimento: null, testo: 'Testo nuovo',
      approfondimento: null, immagini: [], secondaria: false,
    });
    const dopo = await preparaAnteprima(db, cartelle);
    assert.deepEqual(dopo.differenze[0].dettagli, ['Tappa 2 «Beta»: testo del pannello']);
    const portale = () => JSON.parse(readFileSync(join(cartelle.portale, 'prova', 'cammino.json'), 'utf8'));
    assert.equal(portale().tappe[1].testo, 'Testo di Beta');
    await pubblicaAnteprima(db, cartelle);
    assert.equal(portale().tappe[1].testo, 'Testo nuovo');
    assert.ok(!existsSync(`${cartelle.portale}.vecchia`) && !existsSync(`${cartelle.portale}.nuova`));
  } finally {
    rmSync(radice, { recursive: true, force: true });
  }
});

test('il luogo della tappa si sceglie dalla tappa: nuovo (annullato se la tappa non è valida) o spostato sulla mappa', () => {
  const { db, camminoId, tappe, luoghi } = databaseDiProva();
  const modulo = (campi: Record<string, string>) => {
    const m = new FormData();
    for (const [k, v] of Object.entries({ nome: 'Delta', breve: 'Delta', testo: 'Testo di Delta', ...campi })) m.set(k, v);
    return m;
  };
  const quantiLuoghi = () => Number(db.prepare('SELECT count(*) AS n FROM luoghi').get()!.n);

  // un luogo nuovo senza il punto sulla mappa, o con la tappa non valida: non resta niente
  assert.equal(salvaTappaDalModulo(db, camminoId, null, modulo({ luogoNuovo: 'Delta' })).ok, false);
  const nonValida = salvaTappaDalModulo(db, camminoId, null, modulo({ luogoNuovo: 'Delta', luogoLat: '43', luogoLng: '13', testo: '' }));
  assert.equal(nonValida.ok, false);
  assert.equal(quantiLuoghi(), 3);

  // con il punto: il luogo entra nell'anagrafe e la tappa lo usa
  const creata = salvaTappaDalModulo(db, camminoId, null, modulo({ luogoNuovo: 'Delta', luogoLat: '43', luogoLng: '13', luogoAttuale: 'Oggi qui' }));
  assert.ok(creata.ok);
  const delta = leggiTappa(db, creata.id)!;
  assert.deepEqual({ ...db.prepare('SELECT lat, lng, nome_attuale FROM luoghi WHERE id = ?').get(delta.luogoId) }, { lat: 43, lng: 13, nome_attuale: 'Oggi qui' });

  // un luogo esistente spostato sulla mappa: si sposta nell'anagrafe (e per chi lo usa)
  const spostata = salvaTappaDalModulo(db, camminoId, tappe[1], modulo({ nome: 'Beta', breve: 'Beta', testo: 'Testo di Beta', luogoId: String(luoghi.b), luogoLat: '41.5', luogoLng: '11' }));
  assert.ok(spostata.ok && spostata.spostato);
  assert.deepEqual(componiCammino(db, camminoId).cammino.tappe[1].coordinate, [11, 41.5]);
  // senza spostamento non cambia niente
  const ferma = salvaTappaDalModulo(db, camminoId, tappe[1], modulo({ nome: 'Beta', breve: 'Beta', testo: 'Testo di Beta', luogoId: String(luoghi.b), luogoLat: '41.5', luogoLng: '11' }));
  assert.ok(ferma.ok && !ferma.spostato);
});

test('il percorso guidato dice a che punto è ogni passo del cammino', () => {
  const { db, camminoId, tappe } = databaseDiProva();
  const stati = (portale: 'assente' | 'da-aggiornare' | 'aggiornato' = 'assente') =>
    passiDelCammino(db, camminoId, { avvisi: componiCammino(db, camminoId).avvisi, portale }).map((p) => [p.chiave, p.stato]);
  assert.deepEqual(stati(), [['testi', 'fatto'], ['tappe', 'fatto'], ['immagini', 'facoltativo'], ['cartina', 'facoltativo'], ['pubblica', 'da-fare']]);
  assert.equal(stati('aggiornato')[4][1], 'fatto');

  // un'immagine senza crediti, un testo mancante, una cartina non generata, un tracciato che non parte più dalla tappa prima
  const immagine = Number(db.prepare(`INSERT INTO immagini (file, sha256, larghezza, altezza, alt) VALUES ('originali/x.jpg', ?, 800, 600, 'Scavi')`)
    .run('c'.repeat(64)).lastInsertRowid);
  db.prepare('INSERT INTO tappe_immagini (tappa_id, posizione, immagine_id) VALUES (?, 0, ?)').run(tappe[1], immagine);
  db.prepare("UPDATE cammini SET panoramica_testo = '' WHERE id = ?").run(camminoId);
  creaCartina(db, camminoId, { epoca: '1000ac', pulsante: '1000 a.C.', anno: -1000 });
  spostaTappa(db, tappe[2], -1);
  const passi = passiDelCammino(db, camminoId, { avvisi: componiCammino(db, camminoId).avvisi, portale: 'da-aggiornare' });
  assert.deepEqual(passi.map((p) => p.stato), ['da-fare', 'da-controllare', 'da-controllare', 'da-fare', 'da-fare']);
  assert.match(passi[0].testo, /la panoramica/);
  assert.equal(passi[2].href, `/cammini/${camminoId}/tappe/${tappe[1]}`);
});

test("un cammino pubblicato (l'indirizzo è nel QR del libro) non si elimina e torna in bozza solo riscrivendo l'indirizzo", () => {
  const { db, camminoId } = databaseDiProva();
  const { id: _id, frecce: _f, ritornoTappaId: _r, modificatoIl: _m, ...dati } = leggiCammino(db, camminoId)!;
  assert.deepEqual(aggiornaCammino(db, camminoId, { ...dati, stato: 'pubblicato' }), { ok: true });
  // l'indirizzo non cambia nemmeno se il modulo ne manda un altro
  assert.deepEqual(aggiornaCammino(db, camminoId, { ...dati, slug: 'altro', stato: 'pubblicato', titolo: 'Nuovo titolo' }), { ok: true });
  assert.equal(leggiCammino(db, camminoId)!.slug, 'prova');

  const eliminazione = eliminaCammino(db, camminoId);
  assert.equal(eliminazione.ok, false);
  assert.ok(leggiCammino(db, camminoId));

  const senzaConferma = aggiornaCammino(db, camminoId, { ...dati, stato: 'bozza' }, 'prov');
  assert.equal(senzaConferma.ok, false);
  assert.match(senzaConferma.ok ? '' : senzaConferma.errori.conferma ?? '', /«prova»/);
  assert.equal(leggiCammino(db, camminoId)!.stato, 'pubblicato');

  assert.deepEqual(aggiornaCammino(db, camminoId, { ...dati, stato: 'bozza' }, ' prova '), { ok: true });
  assert.equal(leggiCammino(db, camminoId)!.stato, 'bozza');
  assert.deepEqual(eliminaCammino(db, camminoId), { ok: true });
  assert.equal(leggiCammino(db, camminoId), undefined);
});

test("una nuova importazione sostituisce solo ciò che era importato e lascia gli stili del redattore", () => {
  const { db, camminoId } = databaseDiProva();
  const cartina = (colore: string) => ({
    stili: [{ id: 'regno', tipo: 'area' as const, nome: 'Regno', riempimento: colore, opacita: 0.8, contorno: null, spessore: 1 }],
    elementi: { type: 'FeatureCollection' as const, features: [{ type: 'Feature' as const, properties: { stile: 'regno', nome: 'Regno', origine: 'importato' as const }, geometry: { type: 'Polygon', coordinates: [[[10, 40], [11, 40], [11, 41], [10, 40]]] } }] },
    nomi: [['regno', 'Regno', 10.5, 40.5, 3] as [string, string, number, number, number]],
    alone: { type: 'FeatureCollection' as const, features: [] },
  });
  importaCartina(db, { camminoId, epoca: '1000ac', pulsante: '1000 a.C.', anno: -1000, fonte: 'prova.svg', cartina: cartina('#aa0000') });
  db.prepare("UPDATE stili SET colore = '#00aa00'").run(); // il redattore cambia il colore
  const id = Number(db.prepare('SELECT id FROM cartine').get()!.id);
  db.prepare("INSERT INTO nomi (cartina_id, categoria, testo, lng, lat, zoom, origine) VALUES (?, 'regione-antica', 'Scritto a mano', 10, 40, 3, 'disegnato')").run(id);
  const esito = importaCartina(db, { camminoId, epoca: '1000ac', pulsante: 'ignorato', anno: 0, fonte: 'prova.svg', cartina: cartina('#aa0000') });
  assert.equal(esito.nuova, false);
  assert.equal(String(db.prepare('SELECT colore FROM stili').get()!.colore), '#00aa00');
  assert.equal(Number(db.prepare('SELECT count(*) AS n FROM nomi').get()!.n), 2);
  assert.equal(Number(db.prepare('SELECT count(*) AS n FROM elementi').get()!.n), 1);
  const { cammino, cartine } = componiCammino(db, camminoId);
  assert.deepEqual(cammino.epoche, [{ id: '1000ac', pulsante: '1000 a.C.', anno: -1000, cartina: '1000ac.json' }]);
  assert.equal(cartine[0].dati.stili[0].tipo === 'area' && cartine[0].dati.stili[0].riempimento, '#00aa00');
});

test("importando una cartina pubblicata i nomi tengono tutto: inclinazione, sottotitolo, «solo allora», colore, corpo e «sempre visibile»", () => {
  const { db, camminoId } = databaseDiProva();
  type Nome = Cartina['nomi'][number];
  const nomi: Nome[] = [
    ['regione-antica', 'Mezzaluna fertile', 43, 35.3, 3.4, { angolo: 26.4, colore: '#075a07', corpo: 21, sempre: true }],
    ['mare', 'Mare Salato', 35.49, 31.5, 4.4, { oggi: false, colore: '#0b2ee6' }],
    ['regno', 'Regno di\nMari', 40.3, 34, 2.5, { sotto: 'vassallo' }],
    ['regione', 'Sinai', 33.4, 29.6, 3.8],
  ];
  importaCartina(db, {
    camminoId, epoca: '1800ac', pulsante: '1800 a.C.', anno: -1800, fonte: 'prova.svg',
    cartina: { stili: [], elementi: { type: 'FeatureCollection', features: [] }, nomi, alone: { type: 'FeatureCollection', features: [] } },
  });
  // il file che il backoffice ripubblica è quello di partenza
  assert.deepEqual(componiCammino(db, camminoId).cartine[0].dati.nomi, nomi);
});

test('una cartina senza spilli si genera con quelli proposti: i nomi del disegno che sono nell\'anagrafe, sul loro pallino', async () => {
  const { db, camminoId } = databaseDiProva();
  const id = creaCartina(db, camminoId, { epoca: '1000ac', pulsante: '1000 a.C.', anno: -1000 });
  const scritta = (testo: string, x: number, y: number): Testo => ({
    testo, box: [x, y - 3, x + testo.length * 2, y + 3], inizio: [x, y], fine: [x + testo.length * 2, y], angolo: 0, colore: '#231f20', dimensione: 6,
  });
  // tre pallini con il nome accanto (Alfa, Beta e Gamma sono nell'anagrafe), un nome senza luogo e una punta di freccia
  const pallino = (x: number, y: number) => ({
    parti: [[[x - 1, y - 1], [x + 1, y - 1], [x + 1, y + 1], [x - 1, y + 1]] as [number, number][]], riempimento: '#000000', opacita: 1, tratto: null,
    spessore: 0, tratteggiato: false, box: [x - 1, y - 1, x + 1, y + 1] as [number, number, number, number],
  });
  const disegno = {
    cornice: [0, 0, 100, 100], forme: [pallino(20, 80), pallino(50, 50), pallino(80, 20)],
    testi: [scritta('ALFA', 23, 80), scritta('Beta', 53, 50), scritta('Gamma', 83, 20), scritta('Nessuno', 10, 10)],
  } as unknown as Disegno;
  db.prepare('UPDATE cartine SET disegno = ?, classificazione = ? WHERE id = ?').run(JSON.stringify(disegno), JSON.stringify({ colori: {}, testi: {} }), id);

  const proposte = proponiSpilliDellaCartina(db, id);
  assert.deepEqual(proposte.map((p) => [p.nome, p.sx, p.sy, p.stato]), [['Gamma', 80, 20, 'proposto'], ['Beta', 50, 50, 'proposto'], ['Alfa', 20, 80, 'proposto']]);
  salvaPunti(db, id, proposte);
  const esito = await generaCartina(db, id);
  assert.equal(typeof esito.secondi, 'number');
  assert.equal(Number(db.prepare('SELECT count(*) AS n FROM punti_controllo WHERE cartina_id = ?').get(id)!.n), 3);
});

test('i nomi ritoccati a mano restano come li ha lasciati il redattore anche rigenerando la cartina', async () => {
  const { db, camminoId } = databaseDiProva();
  importaCartina(db, {
    camminoId, epoca: '1000ac', pulsante: '1000 a.C.', anno: -1000, fonte: 'prova.svg',
    cartina: { stili: [], elementi: { type: 'FeatureCollection', features: [] }, nomi: [], alone: { type: 'FeatureCollection', features: [] } },
  });
  const id = Number(db.prepare('SELECT id FROM cartine').get()!.id);
  // un disegno con due scritte, classificate come regioni antiche, e quattro spilli agli angoli
  const scritta = (testo: string, x: number, y: number): Testo => ({
    testo, box: [x, y - 3, x + testo.length * 1.2, y + 3], inizio: [x, y], fine: [x + testo.length * 1.2, y], angolo: 0, colore: '#231f20', dimensione: 6,
  });
  const disegno: Disegno = { cornice: [0, 0, 100, 100], forme: [], testi: [scritta('PROVA', 40, 50), scritta('ALTRA', 70, 20)] };
  const [g1, g2] = gruppiDiTesto(disegno);
  const testi = { [g1.chiave]: { uso: 'nome', categoria: 'regione-antica', testo: 'Prova' }, [g2.chiave]: { uso: 'nome', categoria: 'regione-antica', testo: 'Altra' } };
  db.prepare('UPDATE cartine SET disegno = ?, classificazione = ? WHERE id = ?').run(JSON.stringify(disegno), JSON.stringify({ colori: {}, testi }), id);
  [[0, 0, 10, 42], [100, 0, 12, 42], [0, 100, 10, 40], [100, 100, 12, 40]].forEach(([sx, sy, lng, lat], i) => db.prepare(
    "INSERT INTO punti_controllo (cartina_id, posizione, nome, sx, sy, lng, lat, certezza, stato) VALUES (?, ?, ?, ?, ?, ?, ?, 'certa', 'manuale')",
  ).run(id, i, `Angolo ${i + 1}`, sx, sy, lng, lat));
  const tutti = () => leggiNomi(db, id);
  const nomi = () => tutti().filter((n) => n.testo !== 'Altra');

  await generaCartina(db, id);
  const [prima] = nomi();
  assert.deepEqual(tutti().map((n) => n.testo), ['Prova', 'Altra']);
  assert.equal(prima.origine, 'importato');
  spostaNome(db, id, prima.id, 11.5, 41.5);
  assert.equal(nomi()[0].origine, 'modificato');
  const esito = await generaCartina(db, id);
  assert.ok(esito.avvisi.some((a) => a.includes('ritoccati a mano')));
  assert.deepEqual(nomi().map((n) => [n.testo, n.lng, n.lat, n.origine]), [['Prova', 11.5, 41.5, 'modificato']]);

  // anche cambiando il testo: il nome si riconosce dalla scritta del disegno
  modificaNome(db, id, prima.id, { testo: 'Prova ritoccata', sotto: null, colore: '#0b2ee6', corpo: 18, sempre: true, angolo: 10, zoom: 3 });
  await generaCartina(db, id);
  assert.deepEqual(nomi().map((n) => [n.testo, n.colore, n.corpo, n.sempre, n.angolo]), [['Prova ritoccata', '#0b2ee6', 18, true, 10]]);

  // «Com'è nel disegno»: il ritocco si toglie e la generazione ricrea il nome, al suo posto nell'ordine
  ripristinaNome(db, id, prima.id);
  await generaCartina(db, id);
  assert.deepEqual(nomi().map((n) => [n.testo, n.lng, n.lat, n.origine]), [['Prova', prima.lng, prima.lat, 'importato']]);
  assert.deepEqual(tutti().map((n) => n.testo), ['Prova', 'Altra']);
  assert.throws(() => eliminaNome(db, id, nomi()[0].id), /solo i nomi aggiunti/);
});

test('l\'archivio accetta immagini fino a 60 MB e rifiuta quelle più pesanti', async () => {
  const db = apriDatabase(':memory:');
  applicaMigrazioni(db);
  const cartella = mkdtempSync(join(tmpdir(), 'cammini-immagini-'));
  try {
    // un TIFF non compresso di circa 53 MB: con il limite di prima (40 MB) era rifiutato
    const grande = new Uint8Array(await sharp({ create: { width: 4000, height: 4400, channels: 3, background: '#c8a060' } })
      .tiff({ compression: 'none' }).toBuffer());
    assert.ok(grande.byteLength > 50 * 1024 * 1024 && grande.byteLength < PESO_MASSIMO_MB * 1024 * 1024);
    const accettata = await caricaImmagine(db, cartella, grande, 'grande.tif');
    assert.ok(accettata.ok, accettata.ok ? '' : accettata.messaggio);
    const troppo = await caricaImmagine(db, cartella, new Uint8Array(61 * 1024 * 1024), 'troppo.tif');
    assert.deepEqual(troppo, { ok: false, messaggio: 'Il file supera i 60 MB.' });
  } finally {
    rmSync(cartella, { recursive: true, force: true });
  }
});

test('cambiare la didascalia di un\'immagine usata fa risultare il suo cammino da ripubblicare', async () => {
  const { db, camminoId, tappe } = databaseDiProva();
  const immagine = Number(db.prepare(`INSERT INTO immagini (file, sha256, larghezza, altezza, alt, didascalia) VALUES ('originali/x.jpg', 'x', 800, 600, 'Scavi', 'Prima')`)
    .run().lastInsertRowid);
  db.prepare('INSERT INTO tappe_immagini (tappa_id, posizione, immagine_id) VALUES (?, 0, ?)').run(tappe[1], immagine);
  // un portale pubblicato dopo l'ultima modifica del cammino
  const portale = mkdtempSync(join(tmpdir(), 'cammini-portale-'));
  try {
    db.prepare("UPDATE cammini SET modificato_il = '2026-01-01T00:00:00Z' WHERE id = ?").run(camminoId);
    writeFileSync(join(portale, 'indice.json'), JSON.stringify({ generatoIl: '2026-01-02T00:00:00Z', cammini: [] }));
    const dati = { alt: 'Scavi', didascalia: 'Prima', crediti: null, licenza: null };
    aggiornaMetadati(db, immagine, dati); // salvata senza cambiare niente: il cammino resta pubblicato
    assert.deepEqual((await statoPubblicazione(db, portale)).modificatiDopo, []);
    aggiornaMetadati(db, immagine, { ...dati, didascalia: 'Dopo' });
    assert.deepEqual((await statoPubblicazione(db, portale)).modificatiDopo, ['Il cammino di prova']);
  } finally {
    rmSync(portale, { recursive: true, force: true });
  }
});

test('i sottocammini: il padre ha indirizzo e descrizione, comuni alle sue parti, e si elimina solo quando non ne ha', () => {
  const { db, camminoId } = databaseDiProva();
  const dati = { nome: 'n', sottotitolo: null, globoLuogo: null, globoTesto: 'il mio', panoramicaTesto: 'p', etichette: [], ordine: 1, stato: 'bozza' as const };
  const mose = { slug: 'mose', titolo: 'Il cammino di Mosè', luogo: 'Tra Africa e Asia', testo: 'Dal Nilo al Nebo.' };
  const padre = creaPadre(db, mose);
  assert.ok(padre.ok);
  // un indirizzo è di un cammino o di un padre, mai di tutti e due
  const slugDiProva = leggiCammino(db, camminoId)!.slug;
  assert.equal(creaPadre(db, { ...mose, slug: slugDiProva }).ok, false);
  assert.equal(creaCammino(db, { ...dati, slug: 'mose', titolo: 'X' }).ok, false);
  const egitto = creaCammino(db, { ...dati, slug: 'mose-egitto', titolo: 'In Egitto', padreId: padre.id });
  const esodo = creaCammino(db, { ...dati, slug: 'mose-esodo', titolo: "L'Esodo", ordine: 2, padreId: padre.id });
  assert.ok(egitto.ok && esodo.ok);
  assert.deepEqual(elencaCammini(db).map((c) => [c.titolo, c.padre?.slug ?? null]), [['Il cammino di prova', null], ['In Egitto', 'mose'], ["L'Esodo", 'mose']]);
  assert.equal(creaCammino(db, { ...dati, slug: 'y', titolo: 'Y', padreId: 999 }).ok, false);
  // sul globo c'è la descrizione del padre; quella del cammino resta da parte
  assert.deepEqual(componiCammino(db, egitto.id).cammino.globo, { luogo: mose.luogo, testo: mose.testo });
  assert.equal(leggiCammino(db, egitto.id)!.globoTesto, 'il mio');
  // titolo e descrizione cambiano per tutti, e i sottocammini risultano da ripubblicare; l'indirizzo no
  db.exec("UPDATE cammini SET modificato_il = '2026-01-01T00:00:00Z'");
  aggiornaPadre(db, padre.id, { slug: 'altro', titolo: 'Mosè', luogo: null, testo: '' });
  assert.deepEqual(leggiPadre(db, padre.id), { id: padre.id, slug: 'mose', titolo: 'Mosè', luogo: null, testo: '' });
  assert.deepEqual(elencaCammini(db).map((c) => c.modificatoIl > '2026-01-01T00:00:00Z'), [false, true, true]);
  assert.ok(componiCammino(db, esodo.id).avvisi.some((a) => a.includes('descrizione del cammino padre «Mosè»')));
  const testi = passiDelCammino(db, esodo.id, { avvisi: [], portale: 'assente' })[0];
  assert.deepEqual([testi.stato, testi.href], ['da-fare', `/cammini/padre/${padre.id}`]);
  // senza dire niente del padre resta quello di prima; pubblicato non lo lascia, in bozza sì
  const comeEsodo = { ...dati, slug: 'mose-esodo', titolo: "L'Esodo" };
  assert.ok(aggiornaCammino(db, esodo.id, { ...comeEsodo, stato: 'pubblicato' }).ok);
  assert.equal(leggiCammino(db, esodo.id)!.padre!.slug, 'mose');
  assert.equal(aggiornaCammino(db, esodo.id, { ...comeEsodo, stato: 'pubblicato', padreId: null }).ok, false);
  assert.ok(aggiornaCammino(db, esodo.id, { ...comeEsodo, padreId: null }, 'mose-esodo').ok);
  assert.equal(leggiCammino(db, esodo.id)!.padre, null);
  // si elimina solo senza sottocammini
  assert.equal(eliminaPadre(db, padre.id).ok, false);
  assert.ok(eliminaCammino(db, egitto.id).ok);
  assert.ok(eliminaPadre(db, padre.id).ok);
  assert.equal(leggiPadre(db, padre.id), undefined);
  // i moduli
  const modulo = new FormData();
  for (const [k, v] of Object.entries({ slug: 'Mosè', titolo: '', nome: 'X', padre: '' })) modulo.set(k, v);
  const padreSbagliato = validaPadre(modulo, true);
  assert.ok(!padreSbagliato.ok && padreSbagliato.errori.slug && padreSbagliato.errori.titolo);
  modulo.set('slug', 'x'); modulo.set('titolo', 'X');
  const aSe = validaCammino(modulo, true);
  assert.ok(aSe.ok && aSe.dati.padreId === null);
  modulo.set('padre', '7');
  const parte = validaCammino(modulo, true);
  assert.ok(parte.ok && parte.dati.padreId === 7);
});

test('nell\'indice del portale ci sono i padri con le loro parti, e il confronto vede padre, descrizione e ordine', async () => {
  const { db } = databaseDiProva();
  const base = mkdtempSync(join(tmpdir(), 'cammini-padre-'));
  const prima = join(base, 'prima'), dopo = join(base, 'dopo'), poi = join(base, 'poi');
  const dati = { nome: 'n', sottotitolo: null, globoLuogo: null, globoTesto: '', panoramicaTesto: '', etichette: [], stato: 'bozza' as const };
  try {
    const a = creaCammino(db, { ...dati, slug: 'uno', titolo: 'In Egitto', ordine: 1 });
    const b = creaCammino(db, { ...dati, slug: 'due', titolo: "L'Esodo", ordine: 2 });
    const mose = { slug: 'mose', titolo: 'Mosè', luogo: null, testo: 'Dal Nilo al Nebo.' };
    const padre = creaPadre(db, mose);
    assert.ok(a.ok && b.ok && padre.ok);
    await pubblicaPortale(db, { destinazione: prima, registra: false });
    const leggi = (cartella: string) => JSON.parse(readFileSync(join(cartella, 'indice.json'), 'utf8'));
    assert.equal(leggi(prima).padri, undefined); // un padre senza parti non va nel portale
    aggiornaCammino(db, a.id, { ...dati, slug: 'uno', titolo: 'In Egitto', ordine: 3, padreId: padre.id });
    aggiornaCammino(db, b.id, { ...dati, slug: 'due', titolo: "L'Esodo", ordine: 2, padreId: padre.id });
    await pubblicaPortale(db, { destinazione: dopo, registra: false });
    const indice = leggi(dopo);
    assert.deepEqual(indice.cammini.map((c: { id: string; padre?: string }) => [c.id, c.padre]), [['prova', undefined], ['due', 'mose'], ['uno', 'mose']]);
    assert.deepEqual(indice.padri, [{ id: 'mose', titolo: 'Mosè', globo: { luogo: null, testo: 'Dal Nilo al Nebo.' } }]);
    const differenze = await confrontaCammini(dopo, prima);
    assert.deepEqual(differenze.map((d) => [d.titolo, d.esito, d.dettagli]), [
      ['Mosè', 'nuovo', []],
      ['Il cammino di prova', 'uguale', []],
      ["Mosè: L'Esodo", 'cambiato', ['ora fa parte di «Mosè»', 'ordine nel portale', 'Cammino: testo sul globo']],
      ['Mosè: In Egitto', 'cambiato', ['ora fa parte di «Mosè»', 'ordine nel portale', 'Cammino: testo sul globo']],
    ]);
    aggiornaPadre(db, padre.id, { ...mose, titolo: 'Il cammino di Mosè' });
    await pubblicaPortale(db, { destinazione: poi, registra: false });
    assert.deepEqual((await confrontaCammini(poi, dopo)).filter((d) => d.esito !== 'uguale').map((d) => [d.slug, d.dettagli]), [['mose', ['titolo']]]);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
