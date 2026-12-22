// Cammini e tappe: lettura, controllo dei moduli, salvataggio, ordine delle tappe.
import type { DatabaseSync } from 'node:sqlite';
import type { Coordinate, Etichetta } from '../../../../condiviso/cammino.ts';
import { inTransazione } from '../../../db/connessione.ts';
import { MAX_IMMAGINI_TAPPA, type Cammino, type CamminoInElenco, type Errori, type Padre, type Stato, type Tappa, type TappaInElenco } from '../cammini.ts';
import { aggiornaLuogo, creaLuogo, leggiLuogo } from './luoghi.ts';
import { adesso, facoltativo, intero, testo, valoriDi } from './moduli.ts';
import { registraModifica } from './registro.ts';

const json = <T>(valore: unknown, riserva: T): T => (valore == null ? riserva : (JSON.parse(String(valore)) as T));
const opz = (valore: unknown) => (valore == null ? null : String(valore));

// --- Cammini --------------------------------------------------------------------------------------

const comePadre = (r: Record<string, unknown>): Padre =>
  ({ id: Number(r.id), slug: String(r.slug), titolo: String(r.titolo), luogo: opz(r.luogo), testo: String(r.testo) });

export function elencaCammini(db: DatabaseSync): CamminoInElenco[] {
  const padri = new Map(elencaPadri(db).map((p) => [p.id, p]));
  return db.prepare(`SELECT c.*, (SELECT count(*) FROM tappe t WHERE t.cammino_id = c.id) AS tappe,
      (SELECT count(*) FROM cartine k WHERE k.cammino_id = c.id) AS cartine
    FROM cammini c ORDER BY c.ordine, c.titolo COLLATE NOCASE`).all().map((r) => ({
    id: Number(r.id), slug: String(r.slug), titolo: String(r.titolo), stato: String(r.stato) as Stato,
    ordine: Number(r.ordine), padre: padri.get(Number(r.padre_id)) ?? null, tappe: Number(r.tappe), cartine: Number(r.cartine), modificatoIl: String(r.modificato_il),
  }));
}

export function leggiCammino(db: DatabaseSync, id: number): Cammino | undefined {
  const r = db.prepare('SELECT * FROM cammini WHERE id = ?').get(id);
  if (!r) return undefined;
  return {
    id: Number(r.id), slug: String(r.slug), titolo: String(r.titolo), nome: String(r.nome), sottotitolo: opz(r.sottotitolo),
    globoLuogo: opz(r.globo_luogo), globoTesto: String(r.globo_testo), panoramicaTesto: String(r.panoramica_testo),
    etichette: json(r.etichette, []), frecce: json(r.frecce, []), ordine: Number(r.ordine),
    padre: r.padre_id == null ? null : leggiPadre(db, Number(r.padre_id)) ?? null,
    ritornoTappaId: r.ritorno_tappa_id == null ? null : Number(r.ritorno_tappa_id),
    stato: String(r.stato) as Stato, modificatoIl: String(r.modificato_il),
  };
}

// Un cammino nuovo va in fondo: anche nella tendina dei sottocammini, che segue lo stesso ordine.
export const prossimoOrdine = (db: DatabaseSync) => Number(db.prepare('SELECT coalesce(max(ordine) + 1, 0) AS n FROM cammini').get()!.n);

// --- Cammini padre --------------------------------------------------------------------------------

export const elencaPadri = (db: DatabaseSync): Padre[] =>
  db.prepare('SELECT * FROM cammini_padre ORDER BY titolo COLLATE NOCASE').all().map(comePadre);

export function leggiPadre(db: DatabaseSync, id: number): Padre | undefined {
  const r = db.prepare('SELECT * FROM cammini_padre WHERE id = ?').get(id);
  return r && comePadre(r);
}

// Cammini e padri si aprono con lo stesso indirizzo (cammino.html?cammino=…): non possono averne uno uguale.
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const SLUG_NON_VALIDO = 'Solo lettere minuscole senza accenti, numeri e trattini: per esempio «mose» o «paolo-di-tarso».';
const INDIRIZZO_OCCUPATO = 'Questo indirizzo è già di un altro cammino.';
const PADRE_SPARITO = 'Questo cammino padre non c\'è più.';
const indirizzoOccupato = (db: DatabaseSync, slug: string) =>
  Boolean(db.prepare('SELECT 1 FROM cammini WHERE slug = ?1 UNION ALL SELECT 1 FROM cammini_padre WHERE slug = ?1').get(slug));

const CAMPI_PADRE = ['slug', 'titolo', 'luogo', 'testo'] as const;
export type CampoPadre = (typeof CAMPI_PADRE)[number];
export type DatiPadre = Omit<Padre, 'id'>;

export function validaPadre(modulo: FormData, nuovo: boolean): EsitoModulo<DatiPadre, CampoPadre> {
  const valori = valoriDi(modulo, CAMPI_PADRE);
  const errori: Errori<CampoPadre> = {};
  if (nuovo && !SLUG.test(valori.slug)) errori.slug = SLUG_NON_VALIDO;
  if (!valori.titolo) errori.titolo = 'Il titolo è obbligatorio.';
  if (Object.keys(errori).length) return { ok: false, errori, valori };
  return { ok: true, dati: { slug: valori.slug, titolo: valori.titolo, luogo: facoltativo(modulo, 'luogo'), testo: valori.testo } };
}

export function creaPadre(db: DatabaseSync, d: DatiPadre): { ok: true; id: number } | { ok: false; errori: Errori<CampoPadre> } {
  if (indirizzoOccupato(db, d.slug)) return { ok: false, errori: { slug: INDIRIZZO_OCCUPATO } };
  return { ok: true, id: inTransazione(db, () => {
    const id = Number(db.prepare('INSERT INTO cammini_padre (slug, titolo, luogo, testo) VALUES (?, ?, ?, ?)')
      .run(d.slug, d.titolo, d.luogo, d.testo).lastInsertRowid);
    registraModifica(db, { azione: 'creazione', oggetto: 'cammino', titolo: d.titolo, descrizione: 'Cammino padre creato' });
    return id;
  }) };
}

// L'indirizzo non cambia, come per i cammini. Titolo e descrizione si vedono in ogni sottocammino: risultano tutti modificati.
export function aggiornaPadre(db: DatabaseSync, id: number, d: DatiPadre): void {
  inTransazione(db, () => {
    db.prepare('UPDATE cammini_padre SET titolo = ?, luogo = ?, testo = ? WHERE id = ?').run(d.titolo, d.luogo, d.testo, id);
    db.prepare('UPDATE cammini SET modificato_il = ? WHERE padre_id = ?').run(adesso(), id);
    registraModifica(db, { azione: 'modifica', oggetto: 'cammino', titolo: d.titolo, descrizione: 'Titolo o descrizione del cammino padre modificati' });
  });
}

// Si elimina solo un padre senza sottocammini: così non può sparire l'indirizzo di uno che ne ha di pubblicati.
export function eliminaPadre(db: DatabaseSync, id: number): { ok: true } | { ok: false; messaggio: string } {
  const padre = leggiPadre(db, id);
  if (!padre) return { ok: true };
  if (db.prepare('SELECT 1 FROM cammini WHERE padre_id = ?').get(id)) {
    return { ok: false, messaggio: 'Ha ancora dei sottocammini: prima eliminali o toglili da questo cammino padre.' };
  }
  inTransazione(db, () => {
    db.prepare('DELETE FROM cammini_padre WHERE id = ?').run(id);
    registraModifica(db, { azione: 'eliminazione', oggetto: 'cammino', titolo: padre.titolo, descrizione: 'Cammino padre eliminato', datiPrecedenti: { padre } });
  });
  return { ok: true };
}

// Le etichette scritte a mano si scrivono una per riga: «mare; Mar Mediterraneo; 31.6, 33.7»
// (tipo, testo, longitudine e latitudine).
export const etichetteInTesto = (etichette: Etichetta[]) =>
  etichette.map((e) => `${e.tipo}; ${e.testo}; ${e.coordinate[0]}, ${e.coordinate[1]}`).join('\n');

export function etichetteDaTesto(righe: string): { etichette: Etichetta[]; errore: string | null } {
  const etichette: Etichetta[] = [];
  for (const [n, riga] of righe.split(/\r?\n/).entries()) {
    if (!riga.trim()) continue;
    const [tipo, nome, coordinate] = riga.split(';').map((s) => s.trim());
    const [lng, lat] = (coordinate ?? '').split(',').map((s) => Number(s.trim()));
    if (!['mare', 'fiume', 'regione'].includes(tipo) || !nome || !Number.isFinite(lng) || !Number.isFinite(lat)
      || Math.abs(lng) > 180 || Math.abs(lat) > 90) {
      return { etichette, errore: `Riga ${n + 1}: scrivi «tipo; testo; longitudine, latitudine», con tipo mare, fiume o regione.` };
    }
    etichette.push({ tipo: tipo as Etichetta['tipo'], testo: nome, coordinate: [lng, lat] });
  }
  return { etichette, errore: null };
}

// «conferma»: l'indirizzo riscritto da chi rimette in bozza un cammino pubblicato (vedi aggiornaCammino)
const CAMPI_CAMMINO = ['slug', 'titolo', 'nome', 'sottotitolo', 'globoLuogo', 'globoTesto', 'panoramicaTesto', 'etichette', 'ordine', 'stato', 'conferma', 'padre'] as const;
export type CampoCammino = (typeof CAMPI_CAMMINO)[number];
// padreId: null, un cammino a sé; se manca, resta quello di prima
export type DatiCammino = Omit<Cammino, 'id' | 'frecce' | 'padre' | 'ritornoTappaId' | 'modificatoIl'> & { padreId?: number | null };

export type EsitoModulo<D, K extends string> =
  | { ok: true; dati: D }
  | { ok: false; errori: Errori<K>; valori: Record<K, string> };

export function validaCammino(modulo: FormData, nuovo: boolean): EsitoModulo<DatiCammino, CampoCammino> {
  const valori = valoriDi(modulo, CAMPI_CAMMINO);
  const errori: Errori<CampoCammino> = {};
  if (nuovo && !SLUG.test(valori.slug)) errori.slug = SLUG_NON_VALIDO;
  if (!valori.titolo) errori.titolo = 'Il titolo è obbligatorio.';
  if (!valori.nome) errori.nome = 'Il nome è obbligatorio: compare nella legenda.';
  const ordine = valori.ordine ? intero(modulo, 'ordine') : 0;
  if (ordine === null) errori.ordine = 'Un numero intero.';
  const stato = valori.stato === 'pubblicato' ? 'pubblicato' : 'bozza';
  const { etichette, errore } = etichetteDaTesto(valori.etichette);
  if (errore) errori.etichette = errore;
  if (Object.keys(errori).length) return { ok: false, errori, valori };
  return {
    ok: true,
    dati: {
      slug: valori.slug, titolo: valori.titolo, nome: valori.nome, sottotitolo: facoltativo(modulo, 'sottotitolo'),
      globoLuogo: facoltativo(modulo, 'globoLuogo'), globoTesto: valori.globoTesto, panoramicaTesto: valori.panoramicaTesto,
      etichette, ordine: ordine ?? 0, stato, padreId: intero(modulo, 'padre'), // «Fa parte di»: vuoto, un cammino a sé
    },
  };
}

export function creaCammino(db: DatabaseSync, d: DatiCammino): { ok: true; id: number } | { ok: false; errori: Errori<CampoCammino> } {
  if (indirizzoOccupato(db, d.slug)) return { ok: false, errori: { slug: INDIRIZZO_OCCUPATO } };
  if (d.padreId != null && !leggiPadre(db, d.padreId)) return { ok: false, errori: { padre: PADRE_SPARITO } };
  const id = inTransazione(db, () => {
    const { lastInsertRowid } = db.prepare(`INSERT INTO cammini (slug, titolo, nome, sottotitolo, globo_luogo, globo_testo,
        panoramica_testo, etichette, ordine, stato, padre_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(d.slug, d.titolo, d.nome, d.sottotitolo, d.globoLuogo, d.globoTesto, d.panoramicaTesto, JSON.stringify(d.etichette), d.ordine, d.stato,
        d.padreId ?? null);
    const nuovo = leggiCammino(db, Number(lastInsertRowid))!;
    registraModifica(db, {
      azione: 'creazione', oggetto: 'cammino', oggettoId: nuovo.id, camminoId: nuovo.id, titolo: d.titolo,
      descrizione: nuovo.padre ? `Cammino creato, parte di «${nuovo.padre.titolo}»` : 'Cammino creato',
    });
    return nuovo.id;
  });
  return { ok: true, id };
}

// L'indirizzo di un cammino (lo slug: cammino.html?cammino=abramo) si sceglie alla creazione e non si cambia più.
// Quando il cammino è pubblicato quell'indirizzo finisce nel QR stampato sul libro: se il cammino sparisse dal
// portale, i libri già stampati porterebbero a una pagina d'errore. Perciò un cammino pubblicato non si elimina,
// e torna in bozza (la pubblicazione vera conterrà solo i pubblicati) solo riscrivendo l'indirizzo per conferma.
export function aggiornaCammino(db: DatabaseSync, id: number, d: DatiCammino, conferma = ''):
  { ok: true } | { ok: false; errori: Errori<CampoCammino> } {
  const prima = leggiCammino(db, id)!;
  if (prima.stato === 'pubblicato' && d.stato === 'bozza' && conferma.trim() !== prima.slug) {
    return { ok: false, errori: { conferma: `Per rimetterlo in bozza scrivi l'indirizzo del cammino: «${prima.slug}».` } };
  }
  const padreId = d.padreId === undefined ? prima.padre?.id ?? null : d.padreId;
  if (padreId !== null && !leggiPadre(db, padreId)) return { ok: false, errori: { padre: PADRE_SPARITO } };
  // anche l'indirizzo del padre può stare nel QR: un sottocammino pubblicato non lo lascia
  if (prima.padre && padreId !== prima.padre.id && prima.stato === 'pubblicato' && d.stato === 'pubblicato') {
    return { ok: false, errori: { padre: `Il cammino è pubblicato come parte di «${prima.padre.titolo}»: per toglierlo da lì, rimettilo prima in bozza.` } };
  }
  inTransazione(db, () => {
    db.prepare(`UPDATE cammini SET titolo = ?, nome = ?, sottotitolo = ?, globo_luogo = ?, globo_testo = ?, panoramica_testo = ?,
        etichette = ?, ordine = ?, stato = ?, padre_id = ?, modificato_il = ? WHERE id = ?`)
      .run(d.titolo, d.nome, d.sottotitolo, d.globoLuogo, d.globoTesto, d.panoramicaTesto, JSON.stringify(d.etichette), d.ordine,
        d.stato, padreId, adesso(), id);
    const padre = leggiCammino(db, id)!.padre;
    const frasi = [prima.stato === d.stato ? 'Testi o impostazioni del cammino modificati'
      : d.stato === 'pubblicato' ? 'Cammino pubblicato: da ora il suo indirizzo è protetto' : 'Cammino rimesso in bozza (indirizzo confermato)'];
    if (padre?.id !== prima.padre?.id) frasi.push(padre ? `ora fa parte di «${padre.titolo}»` : `non fa più parte di «${prima.padre!.titolo}»`);
    registraModifica(db, { azione: 'modifica', oggetto: 'cammino', oggettoId: id, camminoId: id, titolo: d.titolo, descrizione: frasi.join('; ') });
  });
  return { ok: true };
}

export const NON_ELIMINABILE = "Il cammino è pubblicato: il suo indirizzo è nel QR stampato sul libro. Per eliminarlo, rimettilo prima in bozza.";

// Si elimina il cammino con tutte le sue tappe e cartine; nel registro restano i dati, per sapere che cosa c'era.
// Un cammino pubblicato no (vedi aggiornaCammino).
export function eliminaCammino(db: DatabaseSync, id: number): { ok: true } | { ok: false; messaggio: string } {
  const cammino = leggiCammino(db, id);
  if (!cammino) return { ok: true };
  if (cammino.stato === 'pubblicato') return { ok: false, messaggio: NON_ELIMINABILE };
  inTransazione(db, () => {
    const tappe = elencaTappe(db, id).map((t) => leggiTappa(db, t.id));
    db.prepare('DELETE FROM cammini WHERE id = ?').run(id);
    registraModifica(db, {
      azione: 'eliminazione', oggetto: 'cammino', oggettoId: id, camminoId: id, titolo: cammino.titolo,
      descrizione: 'Cammino eliminato, con tappe e cartine', datiPrecedenti: { cammino, tappe },
    });
  });
  return { ok: true };
}

// Dopo l'ultima tappa il cammino può tornare a una tappa precedente (null: finisce all'ultima). Il tracciato
// del ritorno si rifà alla prossima generazione della cartina.
export function impostaRitorno(db: DatabaseSync, camminoId: number, tappaId: number | null): void {
  const tappe = elencaTappe(db, camminoId);
  const valida = tappaId != null && tappe.slice(0, -1).some((t) => t.id === tappaId);
  const verso = valida ? tappe.find((t) => t.id === tappaId)! : null;
  const c = leggiCammino(db, camminoId)!;
  if ((c.ritornoTappaId ?? null) === (verso?.id ?? null)) return;
  db.prepare('UPDATE cammini SET ritorno_tappa_id = ?, ritorno_tracciato = NULL, modificato_il = ? WHERE id = ?').run(verso?.id ?? null, adesso(), camminoId);
  registraModifica(db, {
    azione: 'modifica', oggetto: 'cammino', oggettoId: camminoId, camminoId, titolo: c.titolo,
    descrizione: verso ? `Dopo l'ultima tappa il cammino torna a «${verso.nome}»` : "Il cammino finisce all'ultima tappa, senza ritorno",
  });
}

const toccaCammino = (db: DatabaseSync, id: number) => db.prepare('UPDATE cammini SET modificato_il = ? WHERE id = ?').run(adesso(), id);

// --- Tappe ----------------------------------------------------------------------------------------

export function elencaTappe(db: DatabaseSync, camminoId: number): TappaInElenco[] {
  return db.prepare(`SELECT t.id, t.posizione, t.nome, t.breve, t.riferimento, l.nome AS luogo,
      coalesce(json_array_length(t.tracciato), 0) AS punti, (SELECT count(*) FROM tappe_immagini ti WHERE ti.tappa_id = t.id) AS immagini
    FROM tappe t JOIN luoghi l ON l.id = t.luogo_id WHERE t.cammino_id = ? ORDER BY t.posizione`).all(camminoId).map((r) => ({
    id: Number(r.id), posizione: Number(r.posizione), nome: String(r.nome), breve: String(r.breve), luogo: String(r.luogo),
    riferimento: opz(r.riferimento), puntiTracciato: Number(r.punti), immagini: Number(r.immagini),
  }));
}

// Le immagini della galleria di una tappa, nell'ordine.
export const immaginiDellaTappa = (db: DatabaseSync, tappaId: number): number[] =>
  db.prepare('SELECT immagine_id FROM tappe_immagini WHERE tappa_id = ? ORDER BY posizione').all(tappaId).map((r) => Number(r.immagine_id));

export function leggiTappa(db: DatabaseSync, id: number): Tappa | undefined {
  const r = db.prepare('SELECT * FROM tappe WHERE id = ?').get(id);
  if (!r) return undefined;
  return {
    id: Number(r.id), camminoId: Number(r.cammino_id), posizione: Number(r.posizione), nome: String(r.nome), breve: String(r.breve),
    breveOggi: opz(r.breve_oggi), luogoId: Number(r.luogo_id), luogoAttuale: opz(r.luogo_attuale), riferimento: opz(r.riferimento), testo: String(r.testo),
    approfondimento: opz(r.approfondimento), immagini: immaginiDellaTappa(db, id),
    tracciato: json<Coordinate[] | null>(r.tracciato, null), secondaria: Boolean(r.secondaria),
  };
}

// La galleria si riscrive intera, nell'ordine dato.
function scriviGalleria(db: DatabaseSync, tappaId: number, immagini: number[]): void {
  db.prepare('DELETE FROM tappe_immagini WHERE tappa_id = ?').run(tappaId);
  const inserisci = db.prepare('INSERT INTO tappe_immagini (tappa_id, posizione, immagine_id) VALUES (?, ?, ?)');
  immagini.forEach((immagineId, posizione) => inserisci.run(tappaId, posizione, immagineId));
}

const CAMPI_TAPPA = ['nome', 'breve', 'breveOggi', 'luogoId', 'luogoAttuale', 'riferimento', 'testo', 'approfondimento', 'immagini', 'secondaria'] as const;
export type CampoTappa = (typeof CAMPI_TAPPA)[number];
export type DatiTappa = Omit<Tappa, 'id' | 'camminoId' | 'posizione' | 'tracciato'>;

export function validaTappa(db: DatabaseSync, modulo: FormData): EsitoModulo<DatiTappa, CampoTappa> {
  const valori = valoriDi(modulo, CAMPI_TAPPA);
  const errori: Errori<CampoTappa> = {};
  if (!valori.nome) errori.nome = 'Il nome è obbligatorio.';
  if (!valori.breve) errori.breve = 'Il nome breve è obbligatorio: compare accanto al pin.';
  else if (valori.breve.length > 24) errori.breve = 'Al massimo 24 caratteri: sta accanto al pin.';
  if (valori.breveOggi && valori.breveOggi.length > 24) errori.breveOggi = 'Al massimo 24 caratteri: sta accanto al pin.';
  const luogoId = intero(modulo, 'luogoId');
  if (luogoId === null || !db.prepare('SELECT 1 FROM luoghi WHERE id = ?').get(luogoId)) {
    errori.luogoId = "Scegli il luogo dall'anagrafe: le coordinate vengono da lì.";
  }
  if (!valori.testo) errori.testo = 'Il testo del pannello è obbligatorio.';
  // galleria della scheda: gli id delle immagini dell'archivio, nell'ordine, separati da virgole
  const immagini = valori.immagini ? valori.immagini.split(',').map((v) => Number(v.trim())) : [];
  if (immagini.some((i) => !Number.isInteger(i) || !db.prepare('SELECT 1 FROM immagini WHERE id = ?').get(i))) {
    errori.immagini = "Un'immagine scelta non è più nell'archivio: toglila dalla galleria.";
  } else if (new Set(immagini).size !== immagini.length) {
    errori.immagini = "Un'immagine compare due volte nella galleria.";
  } else if (immagini.length > MAX_IMMAGINI_TAPPA) {
    errori.immagini = `Al massimo ${MAX_IMMAGINI_TAPPA} immagini per tappa.`;
  }
  if (Object.keys(errori).length) return { ok: false, errori, valori };
  return {
    ok: true,
    dati: {
      nome: valori.nome, breve: valori.breve, breveOggi: facoltativo(modulo, 'breveOggi'), luogoId: luogoId!, luogoAttuale: facoltativo(modulo, 'luogoAttuale'),
      riferimento: facoltativo(modulo, 'riferimento'), testo: valori.testo, approfondimento: facoltativo(modulo, 'approfondimento'),
      immagini, secondaria: modulo.get('secondaria') === 'on',
    },
  };
}

export function creaTappa(db: DatabaseSync, camminoId: number, d: DatiTappa): number {
  return inTransazione(db, () => {
    const posizione = Number(db.prepare('SELECT coalesce(max(posizione) + 1, 0) AS n FROM tappe WHERE cammino_id = ?').get(camminoId)!.n);
    const { lastInsertRowid } = db.prepare(`INSERT INTO tappe (cammino_id, posizione, nome, breve, breve_oggi, luogo_id, luogo_attuale, riferimento,
        testo, approfondimento, secondaria) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(camminoId, posizione, d.nome, d.breve, d.breveOggi, d.luogoId, d.luogoAttuale, d.riferimento, d.testo, d.approfondimento, d.secondaria ? 1 : 0);
    const id = Number(lastInsertRowid);
    scriviGalleria(db, id, d.immagini);
    toccaCammino(db, camminoId);
    registraModifica(db, { azione: 'creazione', oggetto: 'tappa', oggettoId: id, camminoId, titolo: d.nome, descrizione: `Tappa aggiunta, in posizione ${posizione + 1}` });
    return id;
  });
}

export function aggiornaTappa(db: DatabaseSync, id: number, d: DatiTappa): void {
  const tappa = leggiTappa(db, id)!;
  inTransazione(db, () => {
    db.prepare(`UPDATE tappe SET nome = ?, breve = ?, breve_oggi = ?, luogo_id = ?, luogo_attuale = ?, riferimento = ?, testo = ?, approfondimento = ?,
        secondaria = ? WHERE id = ?`)
      .run(d.nome, d.breve, d.breveOggi, d.luogoId, d.luogoAttuale, d.riferimento, d.testo, d.approfondimento, d.secondaria ? 1 : 0, id);
    scriviGalleria(db, id, d.immagini);
    toccaCammino(db, tappa.camminoId);
    registraModifica(db, { azione: 'modifica', oggetto: 'tappa', oggettoId: id, camminoId: tappa.camminoId, titolo: d.nome, descrizione: 'Tappa modificata' });
  });
}

// Il modulo della pagina della tappa, con il luogo scelto da lì: «luogoNuovo» (nome) aggiunge un luogo all'anagrafe
// nel punto «luogoLat»/«luogoLng» scelto sulla mappa; altrimenti quel punto, se diverso, sposta il luogo scelto (e con
// lui tutto ciò che lo usa). Tutto in una transazione: se la tappa non è valida non resta niente, nemmeno il luogo nuovo.
class ErroreModulo extends Error {
  errori: Errori<CampoTappa>;
  constructor(errori: Errori<CampoTappa>) { super('modulo non valido'); this.errori = errori; }
}

export function salvaTappaDalModulo(db: DatabaseSync, camminoId: number, tappaId: number | null, modulo: FormData):
  { ok: true; id: number; spostato: boolean } | { ok: false; errori: Errori<CampoTappa> } {
  const nuovo = String(modulo.get('luogoNuovo') ?? '').trim();
  const lat = Number(String(modulo.get('luogoLat') ?? '').replace(',', '.'));
  const lng = Number(String(modulo.get('luogoLng') ?? '').replace(',', '.'));
  const posizione = modulo.get('luogoLat') && modulo.get('luogoLng') && Number.isFinite(lat) && Number.isFinite(lng)
    && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
  let spostato = false;
  try {
    const id = inTransazione(db, () => {
      if (nuovo) {
        if (!posizione) throw new ErroreModulo({ luogoId: 'Clicca sulla mappa dove si trova il nuovo luogo.' });
        const creato = creaLuogo(db, {
          nome: nuovo, nomeAntico: null, nomeAttuale: String(modulo.get('luogoAttuale') ?? '').trim() || null, altriNomi: [],
          lat: posizione.lat, lng: posizione.lng, tipo: 'citta', certezza: 'probabile',
          nota: `Aggiunto dalla tappa «${String(modulo.get('nome') ?? '').trim()}»`,
        });
        if (!creato.ok) throw new ErroreModulo({ luogoId: creato.errori.nome ?? 'Il luogo nuovo non è valido.' });
        modulo.set('luogoId', String(creato.id));
      }
      const esito = validaTappa(db, modulo);
      if (!esito.ok) throw new ErroreModulo(esito.errori);
      const luogo = leggiLuogo(db, esito.dati.luogoId)!;
      if (!nuovo && posizione && (luogo.lat !== posizione.lat || luogo.lng !== posizione.lng)) {
        const aggiornato = aggiornaLuogo(db, luogo.id, { ...luogo, lat: posizione.lat, lng: posizione.lng });
        if (!aggiornato.ok) throw new ErroreModulo({ luogoId: Object.values(aggiornato.errori).join(' ') });
        spostato = true;
      }
      if (tappaId === null) return creaTappa(db, camminoId, esito.dati);
      aggiornaTappa(db, tappaId, esito.dati);
      return tappaId;
    });
    return { ok: true, id, spostato };
  } catch (errore) {
    if (errore instanceof ErroreModulo) return { ok: false, errori: errore.errori };
    throw errore;
  }
}

// Il tracciato dalla tappa precedente torna una linea dritta (per esempio dopo aver spostato le tappe).
export function togliTracciato(db: DatabaseSync, id: number): void {
  const tappa = leggiTappa(db, id)!;
  db.prepare('UPDATE tappe SET tracciato = NULL WHERE id = ?').run(id);
  toccaCammino(db, tappa.camminoId);
  registraModifica(db, {
    azione: 'modifica', oggetto: 'tappa', oggettoId: id, camminoId: tappa.camminoId, titolo: tappa.nome,
    descrizione: 'Tracciato tolto: dalla tappa precedente una linea dritta', datiPrecedenti: { tracciato: tappa.tracciato },
  });
}

export function eliminaTappa(db: DatabaseSync, id: number): void {
  const tappa = leggiTappa(db, id);
  if (!tappa) return;
  inTransazione(db, () => {
    db.prepare('DELETE FROM tappe WHERE id = ?').run(id);
    // le tappe successive scalano di un posto (una alla volta: la posizione è unica)
    const successive = db.prepare('SELECT id, posizione FROM tappe WHERE cammino_id = ? AND posizione > ? ORDER BY posizione')
      .all(tappa.camminoId, tappa.posizione);
    for (const r of successive) db.prepare('UPDATE tappe SET posizione = ? WHERE id = ?').run(Number(r.posizione) - 1, Number(r.id));
    toccaCammino(db, tappa.camminoId);
    registraModifica(db, {
      azione: 'eliminazione', oggetto: 'tappa', oggettoId: id, camminoId: tappa.camminoId, titolo: tappa.nome,
      descrizione: 'Tappa eliminata', datiPrecedenti: tappa,
    });
  });
}

// Scambia la tappa con quella prima (-1) o dopo (+1). I tracciati restano: se non partono più dalla
// tappa precedente, la pubblicazione li sostituisce con una linea dritta e lo segnala.
export function spostaTappa(db: DatabaseSync, id: number, verso: -1 | 1): void {
  const tappa = leggiTappa(db, id);
  if (!tappa) return;
  const vicina = db.prepare('SELECT id FROM tappe WHERE cammino_id = ? AND posizione = ?').get(tappa.camminoId, tappa.posizione + verso);
  if (!vicina) return;
  inTransazione(db, () => {
    // la posizione è unica: la tappa passa prima da un posto libero, dopo l'ultima
    db.prepare('UPDATE tappe SET posizione = (SELECT max(posizione) + 1 FROM tappe WHERE cammino_id = ?) WHERE id = ?').run(tappa.camminoId, id);
    db.prepare('UPDATE tappe SET posizione = ? WHERE id = ?').run(tappa.posizione, Number(vicina.id));
    db.prepare('UPDATE tappe SET posizione = ? WHERE id = ?').run(tappa.posizione + verso, id);
    toccaCammino(db, tappa.camminoId);
    registraModifica(db, {
      azione: 'modifica', oggetto: 'tappa', oggettoId: id, camminoId: tappa.camminoId, titolo: tappa.nome,
      descrizione: `Tappa spostata dalla posizione ${tappa.posizione + 1} alla ${tappa.posizione + verso + 1}`,
    });
  });
}
