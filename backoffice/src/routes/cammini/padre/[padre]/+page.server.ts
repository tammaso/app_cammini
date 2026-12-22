import { error, fail, redirect } from '@sveltejs/kit';
import { db } from '#lib/server/db.ts';
import { aggiornaPadre, creaPadre, elencaCammini, eliminaPadre, leggiPadre, validaPadre } from '#lib/server/cammini.ts';
import type { Actions, PageServerLoad } from './$types';

// '/cammini/padre/nuovo' crea, '/cammini/padre/3' modifica.
function idDaParametro(parametro: string): number | null {
  if (parametro === 'nuovo') return null;
  const id = Number(parametro);
  if (!Number.isInteger(id) || id <= 0 || !leggiPadre(db, id)) error(404, 'Cammino padre non trovato');
  return id;
}

export const load: PageServerLoad = ({ params }) => {
  const id = idDaParametro(params.padre);
  return {
    padre: id === null ? null : leggiPadre(db, id)!,
    sottocammini: id === null ? [] : elencaCammini(db).filter((c) => c.padre?.id === id),
  };
};

export const actions = {
  salva: async ({ request, params }) => {
    const id = idDaParametro(params.padre);
    const modulo = await request.formData();
    const esito = validaPadre(modulo, id === null);
    if (!esito.ok) return fail(400, { errori: esito.errori, valori: esito.valori });
    if (id === null) {
      const creato = creaPadre(db, esito.dati);
      if (!creato.ok) return fail(400, { errori: creato.errori, valori: { ...esito.dati, luogo: esito.dati.luogo ?? '' } });
      redirect(303, `/cammini/padre/${creato.id}`);
    }
    aggiornaPadre(db, id, esito.dati);
    return { salvato: true };
  },

  elimina: async ({ params }) => {
    const id = idDaParametro(params.padre);
    if (id === null) error(404, 'Cammino padre non trovato');
    const esito = eliminaPadre(db, id);
    if (!esito.ok) return fail(409, { messaggio: esito.messaggio });
    redirect(303, '/cammini');
  },
} satisfies Actions;
