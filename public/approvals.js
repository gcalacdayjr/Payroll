const describe = r => `${r.status}${r.time_in ? ` ${r.time_in}–${r.time_out || '?'}` : ''}, late ${r.late_minutes}m, OT ${r.ot_minutes}m`;
async function loadApprovals() {
  try {
    const rows = await call('approvals');
    $('approvals').replaceChildren(...rows.map(r => {
      const li = item(`${r.name} · ${r.work_date}: ${describe(r)}${r.previous ? ` (was ${describe(JSON.parse(r.previous))})` : ''} · by ${r.changed_by}`);
      const actions = Object.assign(document.createElement('div'), { className: 'actions' });
      for (const [label, approve] of [['Reject', false], ['Approve', true]]) {
        const b = el('button', label, approve ? 'primary' : '');
        b.onclick = async () => {
          b.disabled = true;
          try {
            await call('approvals', { id: r.id, rev: r.rev, approve });
            toast(approve ? 'Entry approved' : 'Entry rejected');
            await loadApprovals();
            sync();
          } catch (err) { b.disabled = false; blockError(actions, err.message); }
        };
        actions.append(b);
      }
      li.append(actions);
      return li;
    }));
    if (!rows.length) $('approvals').replaceChildren(item('Nothing is waiting for approval.'));
  } catch { $('approvals').replaceChildren(item('Connect to the internet to review entries.')); }
}
