-- Cammini divisi in sottocammini (2026-12-22): «Il cammino di Mosè» è fatto di «In Egitto» e «L'Esodo». Il padre ha un
-- indirizzo, un titolo e la descrizione che si legge sul globo; tappe, cartine e tutto il resto sono dei sottocammini,
-- che sono cammini come gli altri, ognuno con il suo indirizzo. Nel portale la pagina del padre mostra titolo,
-- descrizione e la tendina dei sottocammini. Un indirizzo è di un cammino o di un padre, mai di tutti e due (cammini.ts).

CREATE TABLE cammini_padre (
  id      INTEGER PRIMARY KEY,
  slug    TEXT NOT NULL UNIQUE,                    -- cammino.html?cammino=mose: può stare nel QR del libro, non cambia
  titolo  TEXT NOT NULL CHECK (trim(titolo) <> ''), -- «Il cammino di Mosè»
  luogo   TEXT,                                    -- la riga sopra la descrizione: «Tra Africa e Asia»
  testo   TEXT NOT NULL DEFAULT ''                 -- la descrizione, sul globo: vale anche per i sottocammini
) STRICT;

ALTER TABLE cammini ADD COLUMN padre_id INTEGER REFERENCES cammini_padre(id);  -- NULL: un cammino a sé
CREATE INDEX cammini_padre_id ON cammini(padre_id);
