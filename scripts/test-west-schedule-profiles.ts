import assert from 'node:assert/strict';
import {
  applyScheduleImportWithCourses,
  loadScheduleStore,
  normalizeScheduleCourseName,
  parseScheduleJsonImport,
  saveScheduleStore,
  setActiveScheduleProfile,
  type ScheduleBlock,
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

console.log('PASS append preserves schedules, assigns detected course aliases and skips duplicates');
