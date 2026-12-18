import type { BackendEvent } from '@/backend/contract';
/** Display ordering only. Preserve the source timestamp verbatim, including offset and microsecond precision. */
export function compareEventInstants(a:BackendEvent,b:BackendEvent):number{
 const key=(value:string)=>{const milliseconds=Date.parse(value);if(!Number.isFinite(milliseconds))throw new Error('Waktu sumber tidak dapat diurutkan.');const fraction=(value.match(/\.(\d{1,6})(?:Z|[+-]\d{2}:\d{2})$/)?.[1]??'').padEnd(6,'0');return BigInt(milliseconds)*1000n+BigInt(fraction.slice(3)||'0')};
 const left=key(a.occurred_at),right=key(b.occurred_at);return left<right?-1:left>right?1:a.event_id.localeCompare(b.event_id);
}
