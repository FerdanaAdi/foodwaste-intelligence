import {expect,it} from 'vitest';
import {compareEventInstants} from '@/components/workspace/eventOrdering';
import type {BackendEvent} from '@/backend/contract';
const event=(id:string,time:string)=>({event_id:id,occurred_at:time} as BackendEvent);
it('orders UTC instants across offsets instead of lexicographic local clock text',()=>{expect(compareEventInstants(event('a','2026-11-07T12:00:00+08:00'),event('b','2026-11-07T10:00:00Z'))).toBeLessThan(0)});
it('retains microsecond differences and stable IDs for equal instants',()=>{expect(compareEventInstants(event('a','2026-11-07T12:00:00.123456+08:00'),event('b','2026-11-07T04:00:00.123455Z'))).toBeGreaterThan(0);expect(compareEventInstants(event('a','2026-11-07T12:00:00+08:00'),event('b','2026-11-07T04:00:00Z'))).toBeLessThan(0)});
