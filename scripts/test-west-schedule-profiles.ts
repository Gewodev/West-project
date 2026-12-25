import assert from 'node:assert/strict';
import {
  applyScheduleImportWithCourses,
  loadScheduleStore,
  normalizeScheduleCourseName,
  parseScheduleJsonImport,
  saveScheduleStore,
  setActiveScheduleProfile,
  type ScheduleBlock,
  NEW_SCHEDULE_ID,
  getPlannerScheduleProfileIds,
  withNewSchedule,
  withoutSchedule,
  withPlannerLink,
} from '../src/lib/scheduleProfiles';

const storage = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => storage.set(key, value),
} });
Object.defineProperty(globalThis, 'window', { configurable: true, value: new EventTarget() });

const courses = [
  { id: 'math', name: 'Cálculo I', color: '#123456' },
  { id: 'lab', name: 'Laboratorio', color: '#654321' },
];
const monday: ScheduleBlock = {
  id: 'monday', title: 'Cálculo I', day: 0, startTime: '08:00', endTime: '09:00',
  color: '#123456', courseId: 'math',
};
saveScheduleStore({ activeProfileId: 'regular', profiles: [
  { id: 'regular', name: 'Semestre', startHour: 6, endHour: 22, blocks: [monday] },
  { id: 'extra', name: 'Verano', startHour: 6, endHour: 22, blocks: [{ ...monday, id: 'summer', day: 5 }] },
] });

const parsed = parseScheduleJsonImport(JSON.stringify({ name: 'Importación', blocks: [
  { title: 'Cálculo I', day: 'lunes', startTime: '08:00', endTime: '09:00' },
  { title: 'Cálculo I - práctica', day: 'miércoles', startTime: '08:00', endTime: '09:00' },
] }), courses);
assert.ok(parsed.ok);
const practice = parsed.detectedCourses.find(course => course.name === 'Cálculo I - práctica');
const opts = {
  createMissingCourses: false,
  targetProfileId: 'regular',
  mode: 'append' as const,
  courses,
  courseAssignments: { [normalizeScheduleCourseName(practice?.name || '')]: 'lab' },
};

setActiveScheduleProfile('extra');
const result = applyScheduleImportWithCourses(parsed, opts);
const reloaded = loadScheduleStore();
assert.equal(reloaded.activeProfileId, 'extra', 'The import target does not replace the selected profile');
assert.deepEqual(reloaded.profiles[1]?.blocks.map(block => block.id), ['summer'], 'An unrelated profile is preserved');
assert.equal(reloaded.profiles[0]?.name, 'Semestre', 'Appending keeps the target profile name');
assert.deepEqual(reloaded.profiles[0]?.blocks.map(block => [block.day, block.courseId, block.color]), [
  [0, 'math', '#123456'], [2, 'lab', '#654321'],
], 'Existing blocks survive and fuzzy-matched aliases honor manual assignment');
assert.equal(reloaded.profiles[0]?.blocks[0]?.id, 'monday', 'The existing duplicate retains its original ID');
assert.equal(result.blocks.length, 1, 'Only the newly appended block counts as imported');
assert.equal(applyScheduleImportWithCourses(parsed, opts).blocks.length, 0, 'Repeating an append skips identical time slots');

// Connections with the calendar
assert.deepEqual(getPlannerScheduleProfileIds(reloaded), ['extra', 'regular'], 'Looking at another schedule or loading blocks never disconnects one');
const loaded = applyScheduleImportWithCourses(parsed, { createMissingCourses: false, targetProfileId: NEW_SCHEDULE_ID, imageId: 'photo', courses });
const withLoaded = loadScheduleStore();
assert.equal(withLoaded.profiles.length, 3, 'A schedule can be loaded next to the others');
assert.equal(withLoaded.activeProfileId, loaded.profileId, 'The loaded schedule is the one shown');
assert.deepEqual([...getPlannerScheduleProfileIds(withLoaded)].sort(), ['extra', 'regular', loaded.profileId].sort());
assert.deepEqual([withLoaded.profiles[2]?.name, withLoaded.profiles[2]?.imageId, withLoaded.profiles[2]?.blocks.length], ['Importación', 'photo', 2]);
const off = saveScheduleStore(withPlannerLink(withLoaded, 'regular', false));
assert.ok(!getPlannerScheduleProfileIds(off).includes('regular'));
assert.ok(!getPlannerScheduleProfileIds(setActiveScheduleProfile('regular')).includes('regular'), 'A disconnected schedule stays disconnected when it is opened');
assert.deepEqual([...getPlannerScheduleProfileIds(withoutSchedule(off, 'extra'))], [loaded.profileId], 'Deleting one keeps the connection of the rest');
assert.equal(withNewSchedule(off, 'Verano').profile.name, 'Verano 2');
const first = withNewSchedule({ activeProfileId: 'default', profiles: [{ id: 'default', name: 'Horario Principal', startHour: 6, endHour: 22, blocks: [] }] }, 'Ciclo');
assert.deepEqual(first.store.profiles.map(p => p.name), ['Ciclo'], 'The first load replaces the empty starting schedule');

// Hours at the end of the day and rows that cannot be read
const night = parseScheduleJsonImport(JSON.stringify([
  { title: 'Taller', day: 'viernes', start: '10:00 pm', end: '12:00 am' },
  { title: 'Guardia', day: 'domingo', start: '22:00', end: '01:30' },
  { title: 'Seminario', day: 'martes', start: '20:00', end: '24:00' },
  { title: 'Ilegible', day: 'martes', start: 'mañana', end: '10:00' },
  { title: 'Al revés', day: 'martes', start: '10:00', end: '08:00' },
]), []);
assert.ok(night.ok);
assert.deepEqual(night.blocks.map(b => [b.title, b.day, b.startTime, b.endTime]), [
  ['Taller', 4, '22:00', '23:59'], ['Guardia', 6, '22:00', '23:59'], ['Guardia', 0, '00:00', '01:30'], ['Seminario', 1, '20:00', '23:59'],
]);
assert.deepEqual(night.skipped, ['Ilegible', 'Al revés'], 'Rows left out are reported');

// Colours: one per subject, never the one of a course that already exists
const colored = parseScheduleJsonImport(JSON.stringify([
  { title: 'Química', day: 0, start: '08:00', end: '10:00', color: '#3B82F6' },
  { title: 'Álgebra', day: 1, start: '08:00', end: '10:00' },
  { title: 'Química', day: 2, start: '08:00', end: '10:00' },
]), [{ id: 'alg', name: 'Álgebra', color: '#3b82f6' }]);
assert.ok(colored.ok);
assert.deepEqual(colored.blocks.map(b => b.color), ['#8B5CF6', '#3b82f6', '#8B5CF6']);

console.log('PASS append preserves schedules, assigns detected course aliases and skips duplicates');
