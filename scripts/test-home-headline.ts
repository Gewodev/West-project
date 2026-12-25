// The sentence at the top of Inicio says the most pressing thing first.
import assert from 'node:assert/strict';
import { homeFacts, homeHeadline } from '../src/components/home/headline.ts';

const day = { slots: [{ title: 'Cálculo III', start: '14:00', startMin: 840, endMin: 960, kind: 'class' as const }, { title: 'Física II', start: '18:30', startMin: 1110, endMin: 1200, kind: 'class' as const }], dueToday: [], overdue: 0 };
const at = (minute: number, extra = {}) => homeHeadline({ minute, ...day, ...extra });
assert.equal(at(920), 'Cálculo III termina en 40 min');
assert.equal(at(780), 'Cálculo III empieza en 1 h');
assert.equal(at(1000), 'Física II a las 18:30');
assert.equal(at(1000, { clock: () => '6:30pm' }), 'Física II a las 6:30pm');
assert.equal(at(1000, { dueToday: ['Ensayo'] }), 'Hoy vence Ensayo');
assert.equal(at(1000, { dueToday: ['Ensayo', 'Informe'] }), 'Hoy vencen 2 tareas');
assert.equal(at(1230), 'Ya terminaste tus clases de hoy');
assert.equal(at(1230, { overdue: 1 }), 'Tienes 1 tarea atrasada');
assert.equal(homeHeadline({ minute: 600, slots: [], dueToday: [], overdue: 0, name: 'Gus' }), 'Buenos días, Gus');
assert.equal(homeHeadline({ minute: 90, slots: [], dueToday: [], overdue: 0 }), 'Buenas noches');
assert.ok(at(1000, { dueToday: ['Práctica calificada de integrales múltiples con cambio de variable'] }).length < 60);

const facts = { studiedMinutes: 0, goalMinutes: 240, dueToday: 0, overdue: 0, habits: 0, habitsDone: 0 };
assert.equal(homeFacts(facts), 'Tu meta de hoy es 4 h.');
assert.equal(homeFacts({ ...facts, studiedMinutes: 45, dueToday: 1, habits: 3, habitsDone: 1 }), 'Llevas 45 min de 4 h de estudio, vence 1 tarea y van 1 de 3 hábitos.');
assert.equal(homeFacts({ ...facts, studiedMinutes: 250, overdue: 2 }), 'Ya cumpliste tu meta de estudio y hay 2 tareas atrasadas.');
assert.equal(homeFacts({ ...facts, goalMinutes: 0 }), '');
console.log('Frase de Inicio: correcta.');
