async function loadLeave() {
  const form = $('leave-form'), who = form.elements.employee_id, staff = session().role !== 'employee';
  const chosen = who.value;
  who.replaceChildren(...(await all('employees')).map(e => new Option(e.name, e.id)));
  if (chosen) who.value = chosen;
  who.closest('label').hidden = !['admin', 'hr'].includes(session().role);
  try {
    const id = who.closest('label').hidden ? session().employee_id : who.value;
    form.hidden = !id;
    const data = await call('leave' + (staff && id ? '?employee_id=' + encodeURIComponent(id) : ''));
    const type = form.elements.type, picked = type.value;
    type.replaceChildren(...data.balances.map(t => new Option(t.name)));
    if (picked) type.value = picked;
    $('leave-balances').replaceChildren(...(id ? data.balances : []).map(t => {
      const box = el('div', '');
      box.append(el('b', `${t.left} / ${t.days}`), el('span', t.name + (t.paid ? '' : ' (unpaid)')));
      return box;
    }));
    $('leave-list').replaceChildren(...data.requests.map(r => {
      const li = item(`${r.name} · ${r.type} · ${r.from_date} to ${r.to_date} (${r.days} day/s) · ${r.status}`);
      const actions = el('div', '', 'actions');
      const add = (label, approve) => {
        const b = el('button', label, approve ? 'primary' : '');
        b.onclick = async () => {
          try { await call('leave', { decide: r.id, approve }); toast(`Leave ${approve ? 'approved' : label.toLowerCase() + 'ed'}`); await loadLeave(); sync(); }
          catch (err) { blockError(actions, err.message); }
        };
        actions.append(b);
      };
      if (r.status === 'pending') {
        if (r.filed_by === session().username) add('Cancel', false);
        if (['admin', 'hr', 'approver', 'manager'].includes(session().role)) { add('Reject', false); add('Approve', true); }
      }
      li.append(actions);
      return li;
    }));
    if (!data.requests.length) $('leave-list').replaceChildren(item('No leave requests yet.'));
  } catch { $('leave-list').replaceChildren(item('Connect to the internet to use leave.')); }
}
$('leave-form').elements.employee_id.onchange = loadLeave;
$('leave-form').onsubmit = async ev => {
  ev.preventDefault();
  const form = ev.target;
  try {
    await call('leave', Object.fromEntries(new FormData(form)));
    form.elements.from.value = form.elements.to.value = '';
    toast('Leave filed');
    loadLeave();
  } catch (err) { formError(form, err.message); }
};
