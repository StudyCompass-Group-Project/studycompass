import { HttpError, parseString, parseInteger, parseBoolean } from './validate.js';
import { zonedToUtcStrict } from './timezone.js';

const kinds = ['Assignment', 'Exam', 'Quiz', 'Project', 'Other'];
const mime = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' };
const fail = message => { throw new HttpError(400, message); };
const object = (value, label) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(`${label} must be an object`);
  return value;
};
const text = (value, field, max = 4000, required = false) => parseString(value, field, { max, required }) ?? '';

// Canonical, bounded review data. File bytes and arbitrary metadata are never
// accepted here. The selected source file stays on the student's device.
export function parseManualSyllabus(input, timezone) {
  const draft = object(input, 'review');
  if (Buffer.byteLength(JSON.stringify(draft), 'utf8') > 1000000) fail('The review is too large. Shorten its notes before saving.');
  const id = text(draft.id, 'review.id', 100, true);
  if (!/^[A-Za-z0-9_-]+$/.test(id)) fail('Invalid review ID');
  const isSample = parseBoolean(draft.isSample, 'review.isSample', { required: true });
  const source = object(draft.source, 'review.source');
  text(source.name, 'source.name', 255, true);
  const name = source.name;
  if (name.length > 255) fail('Use a source filename of at most 255 characters.');
  const type = mime[name.split('.').at(-1).toLowerCase()];
  if (!type || source.type !== type) fail('The source must be a PDF, PNG, or JPG.');
  const cleanSource = { name, type,
    size: parseInteger(source.size, 'source.size', { required: true, min: 1, max: 10 * 1024 * 1024 }),
    lastModified: parseInteger(source.lastModified, 'source.lastModified', { required: true, min: 0, max: Number.MAX_SAFE_INTEGER }),
  };
  const c = object(draft.course, 'review.course');
  const course = {
    name: text(c.name, 'course.name', 160, true), code: text(c.code, 'course.code', 50),
    instructor: text(c.instructor, 'course.instructor', 255), term: text(c.term, 'course.term', 50),
    topics: text(c.topics, 'course.topics'), notes: text(c.notes, 'course.notes'),
  };
  if (!Array.isArray(draft.deadlines) || draft.deadlines.length > 100) fail('review.deadlines must contain at most 100 items');
  const ids = new Set(), unique = new Set(), assignments = [];
  const deadlines = draft.deadlines.map((value, index) => {
    const item = object(value, `deadlines[${index}]`);
    const deadline = {
      id: text(item.id, 'deadline.id', 100, true), title: text(item.title, 'deadline.title', 255, true),
      kind: text(item.kind, 'deadline.kind', 20, true), topic: text(item.topic, 'deadline.topic'),
      date: text(item.date, 'deadline.date', 10, true), time: text(item.time, 'deadline.time', 5),
      planningTime: text(item.planningTime, 'deadline.planningTime', 5), notes: text(item.notes, 'deadline.notes'),
    };
    if (ids.has(deadline.id)) fail('Every deadline needs a distinct ID');
    ids.add(deadline.id);
    if (!kinds.includes(deadline.kind)) fail('Choose a supported deadline type');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(deadline.date)) fail('Every deadline needs a valid date');
    const date = new Date(`${deadline.date}T12:00:00Z`);
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== deadline.date) fail('Every deadline needs a valid date');
    const clock = deadline.time || deadline.planningTime;
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(clock)) fail(`Choose a due time or an explicit planning cutoff for "${deadline.title}".`);
    if (deadline.time) deadline.planningTime = '';
    const [year, month, day] = deadline.date.split('-').map(Number);
    const [hour, minute] = clock.split(':').map(Number);
    let due;
    try { due = zonedToUtcStrict(year, month, day, hour, minute, timezone).toISOString(); }
    catch (error) { fail(`${deadline.title}: ${error.message}`); }
    const key = `${deadline.title.toLowerCase()}|${due}`;
    if (unique.has(key)) fail(`"${deadline.title}" appears more than once with the same deadline. Remove the duplicate before saving.`);
    unique.add(key);
    assignments.push({
      title: deadline.title,
      description: [deadline.kind, deadline.topic && `Topic: ${deadline.topic}`, deadline.notes,
        !deadline.time && `Due time not stated. Planning cutoff chosen by student: ${deadline.date} ${deadline.planningTime} (${timezone}).`,
        isSample ? 'Reviewed sample data.' : 'Manually reviewed syllabus.'].filter(Boolean).join('\n'),
      due_date: due, estimated_hours: null,
    });
    return deadline;
  });
  return {
    source: 'manual', manual_draft_id: id, review_timezone: timezone,
    review: { id, isSample, source: cleanSource, course, deadlines },
    course: { name: course.name, code: course.code || null, semester: course.term || null,
      teacher_name: course.instructor || null, units: null, color_code: null },
    assignments, class_schedule: [],
  };
}
