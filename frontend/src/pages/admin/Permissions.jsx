import { useEffect, useState } from 'react';
import { Lock } from 'lucide-react';
import toast from 'react-hot-toast';
import AppShell from '../../components/layout/AppShell';
import Button from '../../components/ui/Button';
import { HistoryButton } from '../../components/shared/HistoryDrawer';
import HelpLink from '../../components/shared/HelpLink';
import { LastUpdatedCell } from '../../components/shared/LastUpdated';
import { lastUpdatedText, LAST_UPDATED } from '../../utils/lastUpdated';
import { getPermissions, updatePermissions } from '../../api/settings.api';
import { permissionReleased } from '../../utils/releases';
import { STICKY_HEAD, HEAD_CELL } from '../../components/ui/tableBox';
import TableScroll from '../../components/ui/TableScroll';

// Admin/Owner only: what Accountants, Viewers and the two heads may do. Admin and Owner hold
// every permission, shown ticked and locked. Users, the Audit Log and this page
// are not in the list -- they stay Admin/Owner only. A permission whose screens
// are all still held (utils/releases.js) isn't shown; the draft keeps it as it
// is, so saving never takes it away.
const sameMatrix = (a, b) => a && b && Object.keys(a).every((r) => [...a[r]].sort().join() === [...b[r]].sort().join());

export default function Permissions() {
  const [data, setData] = useState(null);
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getPermissions()
      .then((d) => { if (!cancelled) { setData(d); setDraft(d.matrix); } })
      .catch(() => toast.error('Failed to load permissions'));
    return () => { cancelled = true; };
  }, []);

  const toggle = (role, key) => setDraft((m) => ({
    ...m, [role]: m[role].includes(key) ? m[role].filter((k) => k !== key) : [...m[role], key],
  }));

  const save = async () => {
    setSaving(true);
    try {
      const fresh = await updatePermissions(draft);
      setData(fresh);
      setDraft(fresh.matrix);
      toast.success('Permissions saved — they apply at once');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Save failed');
    } finally { setSaving(false); }
  };

  const catalog = data ? data.catalog.filter((p) => permissionReleased(p.key)) : [];
  const areas = [...new Set(catalog.map((p) => p.area))];
  // Permission, Admin, Owner, each role set here, Last updated by.
  const cols = 4 + (data?.roles?.length || 2);
  const dirty = data && !sameMatrix(draft, data.matrix);

  return (
    <AppShell>
      <div className="mb-6 max-w-3xl">
        <div className="flex items-center justify-between gap-4">
          <h1 className="text-2xl font-bold text-brand">Roles &amp; permissions</h1>
          <HelpLink section="roles-permissions" />
        </div>
        <p className="text-gray-500 text-sm mt-1">
          Admins and Owners can always do everything. Choose what each other role may do; a person with several roles can do
          what any of them allows. A change applies at once, without anyone signing in again. Users, the Audit Log and this page always stay with Admins and Owners.
        </p>
      </div>

      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden max-w-5xl">
        <TableScroll>
          <table className="w-full text-sm">
            <thead className={STICKY_HEAD}>
              <tr>
                <th className={`px-4 py-3 text-left font-semibold text-gray-600 ${HEAD_CELL}`}>Permission</th>
                {['Admin', 'Owner', ...(data?.roles || ['Accountant', 'Viewer'])].map((r) => (
                  <th key={r} className={`px-4 py-3 text-center font-semibold text-gray-600 w-28 ${HEAD_CELL}`}>{r}</th>
                ))}
                <th className={`px-4 py-3 text-left font-semibold text-gray-600 whitespace-nowrap ${HEAD_CELL}`}>{LAST_UPDATED}</th>
              </tr>
            </thead>
            <tbody>
              {!data ? (
                [...Array(4)].map((_, i) => (
                  <tr key={i}><td colSpan={cols} className="px-4 py-3"><div className="h-4 bg-gray-100 rounded animate-pulse" /></td></tr>
                ))
              ) : areas.map((area) => [
                <tr key={area} className="bg-gray-50/60 border-b border-gray-100">
                  <td colSpan={cols} className="px-4 py-2 text-xs font-semibold uppercase tracking-wider text-gray-500">{area}</td>
                </tr>,
                ...catalog.filter((p) => p.area === area).map((p) => (
                  <tr key={p.key} className="border-b border-gray-100">
                    <td className="px-4 py-3">
                      <p className="font-medium text-gray-900">{p.label}</p>
                      <p className="text-xs text-gray-500">{p.description}</p>
                    </td>
                    {['Admin', 'Owner'].map((r) => (
                      <td key={r} className="px-4 py-3 text-center">
                        <span className="inline-flex items-center gap-1 text-gray-400" title="Admin and Owner always have every permission">
                          <input type="checkbox" checked readOnly disabled aria-label={`${r}: ${p.label} (always)`} className="w-4 h-4 accent-brand" />
                          <Lock size={12} />
                        </span>
                      </td>
                    ))}
                    {data.roles.map((r) => (
                      <td key={r} className="px-4 py-3 text-center">
                        <input
                          type="checkbox"
                          checked={draft[r].includes(p.key)}
                          onChange={() => toggle(r, p.key)}
                          aria-label={`${r}: ${p.label}`}
                          className="w-4 h-4 accent-brand cursor-pointer"
                        />
                      </td>
                    ))}
                    <td className="px-4 py-3">
                      <LastUpdatedCell
                        name={data.last_changes?.[p.key]?.user_name} at={data.last_changes?.[p.key]?.at}
                        entityType="role_permissions" entityId={1} what={p.label} title="History — Roles & permissions"
                      />
                    </td>
                  </tr>
                )),
              ])}
            </tbody>
          </table>
        </TableScroll>
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-t border-gray-200">
          <p className="text-xs text-gray-400">
            {lastUpdatedText(data?.updated_by_name, data?.updated_at) || 'The defaults: Accountants do the matching work, Viewers only look, and each head holds its own Purchase Reports approval.'}
          </p>
          <div className="flex items-center gap-2">
            <HistoryButton entityType="role_permissions" entityId={1} title="History — Roles & permissions" />
            <Button variant="ghost" disabled={!dirty || saving} onClick={() => setDraft(data.matrix)}>Discard</Button>
            <Button disabled={!dirty} loading={saving} onClick={save}>Save changes</Button>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
