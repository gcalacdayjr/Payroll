async function loadItems() {
  const form = $('item-form'), who = form.elements.employee_id, chosen = who.value;
  who.replaceChildren(...(await all('employees')).map(e => new Option(e.name, e.id)));
  if (chosen) who.value = chosen;
  try {
    const rows = await call('items');
    $('item-list').replaceChildren(...rows.map(r => {
      const li = item(`${r.employee} · ${r.kind}: ${r.name} ${peso(r.amount)} per pay run${r.kind === 'loan' ? `, ${peso(r.balance)} left` : ''} `);
      const b = el('button', 'Remove');
      b.onclick = async () => {
        if (!confirm('Remove this item?')) return;
        try { await call('items', { remove: r.id }); loadItems(); } catch (err) { blockError(b, err.message); }
      };
      li.append(b);
      return li;
    }));
    if (!rows.length) $('item-list').replaceChildren(item('No loans or allowances yet.'));
  } catch { $('item-list').replaceChildren(item('Connect to the internet to manage these.')); }
}
$('item-form').onsubmit = async ev => {
  ev.preventDefault();
  try {
    await call('items', Object.fromEntries(new FormData(ev.target)));
    ev.target.elements.namedItem('name').value = ev.target.elements.amount.value = ev.target.elements.principal.value = '';
    toast('Saved');
    loadItems();
  } catch (err) { formError(ev.target, err.message); }
};
