<script lang="ts">
  import type { CamminoInElenco, Padre } from '#lib/cammini.ts';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
  const quando = (iso: string) => new Date(iso).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' });

  // I sottocammini stanno insieme sotto il titolo del loro cammino padre, dove compare il primo di loro;
  // in fondo i padri che non ne hanno ancora.
  const gruppi = $derived.by(() => {
    const elenco: { chiave: string; padre: Padre | null; cammini: CamminoInElenco[] }[] = [];
    for (const c of data.cammini) {
      const gruppo = c.padre && elenco.find((g) => g.padre?.id === c.padre!.id);
      if (gruppo) gruppo.cammini.push(c);
      else elenco.push({ chiave: c.padre ? `padre-${c.padre.id}` : `cammino-${c.id}`, padre: c.padre, cammini: [c] });
    }
    for (const p of data.padri) if (!elenco.some((g) => g.padre?.id === p.id)) elenco.push({ chiave: `padre-${p.id}`, padre: p, cammini: [] });
    return elenco;
  });
</script>

<svelte:head><title>Cammini · backoffice</title></svelte:head>

<header class="intestazione-pagina">
  <div>
    <h1>Cammini</h1>
    <p>Ogni cammino ha le sue tappe e le sue cartine storiche. Nel portale compaiono in quest'ordine. Un cammino può essere
      diviso in più sottocammini: in quel caso si crea prima il cammino padre, con il titolo e la
      descrizione comuni.</p>
  </div>
  <div class="azioni">
    <a class="pulsante secondario" href="/cammini/padre/nuovo">Nuovo cammino padre</a>
    <a class="pulsante" href="/cammini/nuovo">Nuovo cammino</a>
  </div>
</header>

<table class="riquadro elenco">
  <thead>
    <tr><th scope="col">Cammino</th><th scope="col">Stato</th><th scope="col" class="numero">Tappe</th>
      <th scope="col" class="numero">Cartine</th><th scope="col">Modificato</th></tr>
  </thead>
  <tbody>
    {#each gruppi as g (g.chiave)}
      {#if g.padre}
        <tr class="padre">
          <td colspan="5">
            <div class="riga-padre">
              <a href="/cammini/padre/{g.padre.id}"><strong>{g.padre.titolo}</strong></a> <code class="slug">{g.padre.slug}</code>
              <a class="piccolo" href="/cammini/nuovo?padre={g.padre.id}">+ Sottocammino</a>
            </div>
          </td>
        </tr>
      {/if}
      {#each g.cammini as c (c.id)}
        <tr class:figlio={g.padre !== null}>
          <td><a href="/cammini/{c.id}">{c.titolo}</a> <code class="slug">{c.slug}</code></td>
          <td><span class="etichetta" class:ok={c.stato === 'pubblicato'}>{c.stato}</span></td>
          <td class="numero">{c.tappe}</td>
          <td class="numero">{c.cartine}</td>
          <td>{quando(c.modificatoIl)}</td>
        </tr>
      {/each}
    {:else}
      <tr><td class="vuoto" colspan="5">Nessun cammino: creane uno o carica i dati del prototipo (npm run carica-prototipo).</td></tr>
    {/each}
  </tbody>
</table>

<style>
  .azioni { flex: none; }
  .slug { color: var(--ink-faint); font-size: .85rem; margin-left: .3rem; }
  .padre td { background: var(--surface-alt); }
  .riga-padre { display: flex; align-items: center; gap: .6rem; flex-wrap: wrap; }
  .piccolo { font: inherit; font-size: .85rem; padding: .15rem .6rem; border: 1px solid var(--line); border-radius: 6px; background: var(--surface); color: var(--ink); text-decoration: none; cursor: pointer; }
  .piccolo:hover { border-color: var(--accent); }
  .figlio td:first-child { padding-left: 2.2rem; }
</style>
