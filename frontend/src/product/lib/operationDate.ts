import { authSnapshot } from '@/backend/auth';

/** Today's date in WITA (UTC+08:00), the zone the local operator forms default to. */
export const todayWita = () => new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);

/** Standard demo forms open on their fixture day. LOCAL_OPERATOR (ADR-005) forms open on today, so manual records
 * never land on a fixture date by default. The field stays editable in both modes. */
export function initialOperationDate(fixtureDate: string) {
  return authSnapshot().session?.runtime_mode === 'local_operator' ? todayWita() : fixtureDate;
}
