import { apiFetch } from './index';
import type { Course as WestCourse, SubjectMaterial, SubjectTopic } from '../../store/AppContext';

interface Course {
  id: string;
  name: string;
  section?: string;
  descriptionHeading?: string;
  description?: string;
  enrollmentCode?: string;
  courseState: 'ACTIVE' | 'ARCHIVED' | 'PROVISIONED';
  teacherGroupEmail?: string;
  courseGroupEmail?: string;
}

type PageToken = { nextPageToken?: string };
type ClassroomTopic = { topicId: string; name: string; updateTime?: string };

interface CourseWork {
  courseId: string;
  id: string;
  title: string;
  description?: string;
  state: 'PUBLISHED' | 'DRAFT' | 'DELETED';
  alternateLink?: string;
  creationTime: string;
  dueDate?: { year: number; month: number; day: number };
  dueTime?: { hours: number; minutes: number };
  maxPoints?: number;
  topicId?: string;
  materials?: { link?: { url?: string; title?: string }; driveFile?: { driveFile?: { alternateLink?: string; title?: string } }; youtubeVideo?: { alternateLink?: string; title?: string }; form?: { formUrl?: string; title?: string } }[];
}

interface CourseWorkResponse {
  courseWork: CourseWork[];
}

interface Submission {
  id: string;
  courseWorkId: string;
  state: 'CREATED' | 'TURNED_IN' | 'RETURNED' | 'RECLAIMED_BY_STUDENT';
  alternateLink?: string;
  assignedGrade?: number;
}

interface SubmissionsResponse {
  studentSubmissions: Submission[];
}

async function listPages<T>(path: string, field: string, limit = 10): Promise<T[]> {
  const result: T[] = [];
  let token = '';
  for (let page = 0; page < limit; page++) {
    const separator = path.includes('?') ? '&' : '?';
    const params = new URLSearchParams({ pageSize: '100', ...(token && { pageToken: token }) });
    const response = await apiFetch<PageToken & Record<string, unknown>>(`${path}${separator}${params}`);
    const rows = response[field];
    if (Array.isArray(rows)) result.push(...rows);
    token = response.nextPageToken || '';
    if (!token) break;
  }
  return result;
}

export function listCourses(): Promise<Course[]> {
  return listPages('/v1/courses?courseStates=ACTIVE', 'courses');
}

export function getCourseWork(courseId: string): Promise<CourseWork[]> {
  return listPages(`/v1/courses/${encodeURIComponent(courseId)}/courseWork`, 'courseWork');
}

export async function readClassroomMaterial(courseId: string): Promise<Pick<WestCourse, 'groups' | 'studyTopics'>> {
  const route = `/v1/courses/${encodeURIComponent(courseId)}`;
  const [topics, assignments, readings] = await Promise.all([
    listPages<ClassroomTopic>(`${route}/topics`, 'topic'),
    getCourseWork(courseId),
    listPages<CourseWork>(`${route}/courseWorkMaterials`, 'courseWorkMaterial'),
  ]);
  const createdAt = Date.now();
  const topicId = (id: string) => `classroom:${courseId}:${id}`;
  const allTopics: ClassroomTopic[] = [...topics, { topicId: 'general', name: 'Material general' }];
  const knownTopics = new Set(topics.map(topic => topic.topicId));
  const work = [...assignments, ...readings].filter(row => row.state === 'PUBLISHED');
  const topicWork = new Map<string, CourseWork[]>();
  for (const row of work) {
    const id = row.topicId && knownTopics.has(row.topicId) ? row.topicId : 'general';
    const existing = topicWork.get(id) || [];
    existing.push(row); topicWork.set(id, existing);
  }
  const studyTopics: SubjectTopic[] = allTopics.filter(topic => topic.topicId !== 'general' || topicWork.has('general')).map(topic => {
    const links = new Map<string, SubjectMaterial>();
    const addLink = (url?: string, name?: string) => {
      if (!url?.startsWith('https://') || links.has(url)) return;
      links.set(url, { id: `${topicId(topic.topicId)}:${url}`, type: 'resource', name: name || 'Material de Classroom', dataUrl: url, fileType: 'link', createdAt, columnIndex: 0 });
    };
    for (const row of topicWork.get(topic.topicId) || []) {
      addLink(row.alternateLink, row.title);
      for (const material of row.materials || []) {
        addLink(material.link?.url, material.link?.title);
        addLink(material.driveFile?.driveFile?.alternateLink, material.driveFile?.driveFile?.title);
        addLink(material.youtubeVideo?.alternateLink, material.youtubeVideo?.title);
        addLink(material.form?.formUrl, material.form?.title);
      }
    }
    return { id: topicId(topic.topicId), title: topic.name, groupId: `classroom:${courseId}`, status: 'pending', createdAt,
      nextReview: createdAt, reviewLevel: 0, materials: [...links.values()] };
  });
  return { groups: [{ id: `classroom:${courseId}`, name: 'Google Classroom', createdAt }], studyTopics };
}

export async function getSubmissions(courseId: string, courseWorkId: string): Promise<Submission[]> {
  try {
    const res = await apiFetch<SubmissionsResponse>(
      `/v1/courses/${courseId}/courseWork/${courseWorkId}/studentSubmissions`,
    );
    return res.studentSubmissions || [];
  } catch {
    return [];
  }
}

export async function importClassroomCourses(): Promise<{
  courses: { id: string; name: string; section?: string; description?: string; color?: string }[];
}> {
  const courses = await listCourses();
  const colors = ['#E11D48', '#3B82F6', '#10B981', '#F59E0B', '#8B5CF6', '#EC4899', '#14B8A6'];
  return {
    courses: courses.map((c, i) => ({
      id: c.id,
      name: c.name,
      section: c.section,
      description: c.descriptionHeading || c.description,
      color: colors[i % colors.length],
    })),
  };
}

export async function importClassroomAssignments(courseId: string): Promise<{
  assignments: { title: string; description?: string; dueDate?: string; url?: string }[];
}> {
  const work = await getCourseWork(courseId);
  return {
    assignments: work
      .filter(w => w.state === 'PUBLISHED')
      .map(w => ({
        title: w.title,
        description: w.description,
        dueDate: w.dueDate
          ? `${w.dueDate.year}-${String(w.dueDate.month).padStart(2, '0')}-${String(w.dueDate.day).padStart(2, '0')}`
          : undefined,
        url: w.alternateLink,
      })),
  };
}
