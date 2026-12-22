<script lang="ts">
  // Il cammino padre («Il cammino di Mosè»): indirizzo, titolo e descrizione, e l'elenco dei suoi sottocammini.
  import { enhance } from '$app/forms';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();

  const p = $derived(data.padre);
  const titolo = $derived(p ? p.titolo : 'Nuovo cammino padre');
  // Dopo un errore si ripropongono i valori inviati, altrimenti quelli salvati.
  const valori = $derived(form?.valori ?? { slug: p?.slug ?? '', titolo: p?.titolo ?? '', luogo: p?.luogo ?? '', testo: p?.testo ?? '' });
  const errori: Record<string, string | undefined> = $derived(form?.errori ?? {});
</script>

<svelte:head><title>{titolo} · Cammini</title></svelte:head>

<header class="intestazione-pagina">
  <div>
    <p><a href="/cammini">← Cammini</a> · cammino padre</p>
    <h1>{titolo}</h1>
    {#if p}
      <p>Indirizzo nel portale: <code>cammino.html?cammino={p.slug}</code>
        · <a href="http://localhost:8000/prototipo/cammino.html?cammino={p.slug}" target="_blank" rel="noopener">vedi nel portale ↗</a></p>
    {:else}
      <p>Per un cammino diviso in più percorsi: «Il cammino di Mosè», fatto di «In Egitto» e «L'Esodo». Prima si crea il padre, poi i
        sottocammini.</p>
    {/if}
  </div>
</header>

{#if form?.messaggio}<p class="avviso" role="alert">{form.messaggio}</p>{/if}
{#if form?.salvato}<p class="conferma" role="status">Salvato. Per vederlo nel portale, <a href="/pubblicazione">prepara l'anteprima e pubblica</a>.</p>{/if}

<form class="riquadro modulo" method="POST" action="?/salva" use:enhance={() => async ({ update }) => update({ reset: false })}>
  {#if !p}
    <div class="campo">
      <label for="slug">Indirizzo</label>
      <span class="aiuto">Apre la pagina con la descrizione e la scelta del percorso (cammino.html?cammino=…): è quello adatto al QR del libro.
        Minuscole, numeri e trattini; dopo la creazione non si cambia più.</span>
      <input id="slug" name="slug" value={valori.slug} placeholder="mose" required pattern="[a-z0-9]+(-[a-z0-9]+)*" aria-invalid={errori.slug ? 'true' : undefined} />
      {#if errori.slug}<span class="errore">{errori.slug}</span>{/if}
    </div>
  {/if}
  <div class="campo">
    <label for="titolo">Titolo</label>
    <span class="aiuto">In testa al pannello, anche nei sottocammini.</span>
    <input id="titolo" name="titolo" value={valori.titolo} placeholder="Il cammino di Mosè" required aria-invalid={errori.titolo ? 'true' : undefined} />
    {#if errori.titolo}<span class="errore">{errori.titolo}</span>{/if}
  </div>
  <div class="campo">
    <label for="luogo">Dove</label>
    <span class="aiuto">Una riga sopra la descrizione; si può lasciare vuota.</span>
    <input id="luogo" name="luogo" value={valori.luogo} placeholder="Tra Africa e Asia" />
  </div>
  <div class="campo">
    <label for="testo">Descrizione</label>
    <span class="aiuto">Si legge con il globo che gira, prima di scegliere il percorso. Resta anche sul globo di ogni sottocammino.</span>
    <textarea id="testo" name="testo" value={valori.testo}></textarea>
  </div>
  <div class="azioni">
    <button class="pulsante" type="submit">{p ? 'Salva' : 'Crea il cammino padre'}</button>
    <a class="pulsante secondario" href="/cammini">Annulla</a>
    {#if p && data.sottocammini.length}
      <span class="spinta aiuto">Si elimina solo quando non ha più sottocammini.</span>
    {:else if p}
      <button class="pulsante pericolo spinta" type="submit" formaction="?/elimina" formnovalidate
        onclick={(evento) => { if (!confirm(`Eliminare il cammino padre «${p.titolo}»?`)) evento.preventDefault(); }}>Elimina</button>
    {/if}
  </div>
</form>

{#if p}
  <section class="riquadro sezione">
    <div class="intestazione-sezione">
      <h2>Sottocammini</h2>
      <a class="pulsante secondario" href="/cammini/nuovo?padre={p.id}">+ Sottocammino</a>
    </div>
    <p class="aiuto">Ognuno ha le sue tappe, la sua legenda e le sue epoche. Con uno solo il portale lo apre direttamente; da due in su
      compare la tendina per scegliere, in quest'ordine.</p>
    <table class="elenco">
      <thead><tr><th scope="col">Sottocammino</th><th scope="col">Stato</th><th scope="col" class="numero">Tappe</th><th scope="col" class="numero">Cartine</th></tr></thead>
      <tbody>
        {#each data.sottocammini as c (c.id)}
          <tr>
            <td><a href="/cammini/{c.id}">{c.titolo}</a></td>
            <td><span class="etichetta" class:ok={c.stato === 'pubblicato'}>{c.stato}</span></td>
            <td class="numero">{c.tappe}</td><td class="numero">{c.cartine}</td>
          </tr>
        {:else}
          <tr><td class="vuoto" colspan="4">Nessun sottocammino: il cammino padre compare nel portale quando ne ha almeno uno.</td></tr>
        {/each}
      </tbody>
    </table>
  </section>
{/if}

<style>
  .modulo { max-width: none; margin-bottom: 1.25rem; }
  .sezione { padding: 1rem 1.25rem; }
  .sezione .elenco th, .sezione .elenco td { padding: .5rem .6rem; }
  .intestazione-sezione { display: flex; justify-content: space-between; align-items: center; gap: 1rem; }
  h2 { font-size: 1.1rem; }
  .aiuto { color: var(--ink-soft); font-size: .9rem; }
  .conferma { padding: .75rem 1rem; border-radius: var(--radius-sm); background: var(--accent-tint); color: var(--accent-ink); margin-bottom: 1rem; }
</style>
