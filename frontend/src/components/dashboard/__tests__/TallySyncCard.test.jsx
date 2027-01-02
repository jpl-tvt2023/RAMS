import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import TallySyncCard from '../TallySyncCard';
import * as syncApi from '../../../api/sync.api';

vi.mock('../../../api/sync.api', () => ({ getSyncStatus: vi.fn() }));

const company = (overrides = {}) => ({
  id: 1, name: 'Roymax Products LLP ( Maharashtra )', code: 'MH', state_name: 'Maharashtra', gstin: '27ABGFR0562B1ZI',
  vouchers: 3774, loaded_in_tally: true, pending: false,
  sync: {
    altVchId: 56845, altMstId: 25247, backfillThrough: '2027-03-31', backfillDone: true, needsResync: false,
    lastLightAt: '2026-10-05 10:00:00', lastHeavyAt: '2026-10-04 14:30:00', lastCheckedAt: '2026-10-05 10:05:00',
  },
  last_run: { kind: 'light', status: 'ok', errors: [] },
  ...overrides,
});

const renderCard = (props) => render(<MemoryRouter><TallySyncCard {...props} /></MemoryRouter>);

describe('TallySyncCard', () => {
  beforeEach(() => vi.clearAllMocks());

  test('shows the Connector online, Tally answering, the Educational-mode warning and each company', async () => {
    syncApi.getSyncStatus.mockResolvedValue({
      sync_from: '2026-06-08',
      connector: {
        name: 'Dev PC', version: '0.2.0', last_seen_at: '2026-10-05 10:05:00', online: true,
        tally: { reachable: true, educational: true }, activity: { state: 'idle' }, last_error: null,
      },
      companies: [
        company(),
        company({ id: 2, code: 'HR', name: 'ROYMAX PRODUCTS LLP ( HARYANA )', vouchers: 26, pending: true }),
        company({
          id: 3, code: 'WB', name: 'ROYMAX PRODUCTS LLP ( WEST BENGAL )', vouchers: 9, loaded_in_tally: false,
          sync: { ...company().sync, backfillDone: false, backfillThrough: '2026-06-30' },
          last_run: { kind: 'backfill', status: 'failed', errors: ['Tally stopped answering'] },
        }),
      ],
    });
    renderCard({ isAdmin: true });

    expect(await screen.findByText('Connector online')).toBeInTheDocument();
    expect(screen.getByText('Tally is answering.')).toBeInTheDocument();
    expect(screen.getByText(/Educational mode/)).toBeInTheDocument();
    expect(screen.getByText('3,774')).toBeInTheDocument();
    expect(screen.getByText('Up to date')).toBeInTheDocument();
    expect(screen.getByText('Changes waiting in Tally')).toBeInTheDocument();
    expect(screen.getByText('Backfilling — done through 30 Jun 2026')).toBeInTheDocument();
    expect(screen.getByText('Not loaded in Tally')).toBeInTheDocument();
    expect(screen.getByText('Last run failed: Tally stopped answering')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Tally companies' })).toHaveAttribute('href', '/admin/companies');
  });

  test('an offline Connector, and no company synced yet', async () => {
    syncApi.getSyncStatus.mockResolvedValue({
      sync_from: '2026-06-08',
      connector: { name: 'Office PC', version: '0.2.0', last_seen_at: '2026-10-05 08:00:00', online: false, tally: null, activity: null },
      companies: [],
    });
    renderCard({ isAdmin: false });
    expect(await screen.findByText('Connector offline')).toBeInTheDocument();
    expect(screen.getByText(/No company is being synced yet/)).toBeInTheDocument();
    expect(screen.getByText(/An Admin or Owner chooses/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Tally companies' })).toBeNull();
  });

  const connector = (tally, extra = {}) => ({
    name: 'Office PC', version: '0.8.1', last_seen_at: '2026-12-31 04:30:00', online: true,
    tally, activity: { state: 'idle' }, last_error: null, ...extra,
  });

  test('TallyPrime not open yet is a calm purple line with its start time, and no row says "Not loaded in Tally"', async () => {
    syncApi.getSyncStatus.mockResolvedValue({
      sync_from: '2026-06-08',
      connector: connector({
        reachable: false, waiting: true, code: 'UNREACHABLE', since: '2026-12-31T04:26:00.000Z',
        message: 'Nothing is listening on 127.0.0.1:9000. Is TallyPrime open…?',
      }),
      companies: [company({ loaded_in_tally: false }), company({ id: 2, code: 'HR', loaded_in_tally: false })],
    });
    renderCard({ isAdmin: true });
    const line = await screen.findByText(/TallyPrime isn’t open yet on the office PC/);
    expect(line).toHaveTextContent('(since 31 Dec 2026, 09:56 am)');
    expect(line).toHaveTextContent('RAMS syncs within a minute of it opening. Nothing to fix.');
    expect(line.closest('p')).toHaveClass('text-purple-700');
    expect(screen.queryByText(/Tally is not answering/)).toBeNull();
    expect(screen.queryByText('Not loaded in Tally')).toBeNull();
  });

  test('an older Connector (no "waiting") saying nothing is listening reads the same way', async () => {
    syncApi.getSyncStatus.mockResolvedValue({
      sync_from: '2026-06-08',
      connector: connector(
        { reachable: false, message: 'Nothing is listening on 127.0.0.1:9000. Is TallyPrime open…?' },
        { version: '0.8.0', last_error: 'Tally: Nothing is listening on 127.0.0.1:9000.' },
      ),
      companies: [company({ loaded_in_tally: false })],
    });
    renderCard({ isAdmin: true });
    const line = await screen.findByText(/TallyPrime isn’t open yet on the office PC\./);
    expect(line).not.toHaveTextContent('since');
    expect(screen.queryByText(/Tally is not answering/)).toBeNull();
  });

  test('a real Tally fault stays red with its message, and unloaded companies are still flagged', async () => {
    syncApi.getSyncStatus.mockResolvedValue({
      sync_from: '2026-06-08',
      connector: connector({ reachable: false, waiting: false, code: 'TIMEOUT', message: 'Tally did not answer within 300 s' }),
      companies: [company({ loaded_in_tally: false })],
    });
    renderCard({ isAdmin: true });
    const line = await screen.findByText('Tally is not answering: Tally did not answer within 300 s');
    expect(line).toHaveClass('text-danger');
    expect(screen.queryByText(/isn’t open yet/)).toBeNull();
    expect(screen.getByText('Not loaded in Tally')).toBeInTheDocument();
  });

  test('before any Connector has reported', async () => {
    syncApi.getSyncStatus.mockResolvedValue({ sync_from: '2026-06-08', connector: null, companies: [] });
    renderCard({ isAdmin: true });
    expect(await screen.findByText('No Connector has reported yet.')).toBeInTheDocument();
  });

  describe('refreshing', () => {
    let hidden;
    const look = (away) => act(async () => { hidden = away; document.dispatchEvent(new Event('visibilitychange')); });
    const minutes = (n) => act(async () => { await vi.advanceTimersByTimeAsync(n * 60000); });

    beforeEach(() => {
      hidden = false;
      vi.useFakeTimers();
      vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
      syncApi.getSyncStatus.mockResolvedValue({ sync_from: '2026-06-08', connector: null, companies: [] });
    });
    afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

    test('every minute while seen, not while hidden, and at once on coming back', async () => {
      const { unmount } = renderCard();
      await minutes(2);
      expect(syncApi.getSyncStatus).toHaveBeenCalledTimes(3);
      await look(true);
      await minutes(30);
      expect(syncApi.getSyncStatus).toHaveBeenCalledTimes(3);
      await look(false);
      expect(syncApi.getSyncStatus).toHaveBeenCalledTimes(4);
      unmount();
      await look(false);
      await minutes(5);
      expect(syncApi.getSyncStatus).toHaveBeenCalledTimes(4);
    });
  });
});
