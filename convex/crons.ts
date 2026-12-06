import {cronJobs} from 'convex/server';
import {internal} from './_generated/api';

const crons=cronJobs();
crons.weekly('Sincronizar reportes Gmail',{dayOfWeek:'monday',hourUTC:13,minuteUTC:0},internal.gmail.syncAll);
crons.interval('Sincronizar inventario y ventas',{hours:1},internal.inventory.syncAll);
crons.interval('Programar importaciones Vendty',{minutes:5},internal.vendty.tick);
crons.interval('Ejecutar importaciones Vendty en AWS',{minutes:1},internal.vendtyCloud.tick);
crons.daily('Limpiar detalle vencido',{hourUTC:8,minuteUTC:17},internal.cleanup.expired);
export default crons;
