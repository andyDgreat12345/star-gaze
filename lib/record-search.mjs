// The repository has already restricted this snapshot to readable campaigns.
export function searchRecords(snapshot, params) {
  const query = (params.get('q') || '').trim().toLowerCase().slice(0, 160);
  const words = query.split(/[\s,]+/).filter(Boolean);
  const quality = params.get('quality') || 'all';
  const campaign = params.get('dataset') || '';
  const requested = Number(params.get('page') || 1);
  if (!['all', 'usable', 'excluded', 'unmapped'].includes(quality) || !Number.isSafeInteger(requested) || requested < 1) throw Error('Invalid reading filters.');
  const files = new Map(snapshot.datasets.map(file => [file.id, file.name]));
  const found = snapshot.observations.filter(row => {
    if (campaign && !row.dataset_ids.includes(campaign)) return false;
    if (quality === 'usable' && !row.usable || quality === 'excluded' && row.usable || quality === 'unmapped' && row.mapped) return false;
    if (!words.length) return true;
    const local = row.timestamp ? new Date(Date.parse(row.timestamp) + 8 * 3600000).toISOString().slice(0, 19).replace('T', ' ') : '';
    const fields = [row.device_id, local, row.latitude, row.longitude, ...row.flags.map(f => f.replaceAll('_', ' ')), ...row.dataset_ids.map(id => files.get(id))].join(' ').toLowerCase();
    return words.every(word => fields.includes(word));
  });
  found.sort((a,b) => (b.timestamp || '').localeCompare(a.timestamp || '') || a.id.localeCompare(b.id));
  const perPage = 25;
  const pages = Math.max(1, Math.ceil(found.length / perPage));
  const page = Math.min(requested, pages);
  return {total: found.length, page, pages, perPage, records: found.slice((page-1)*perPage, page*perPage)};
}
