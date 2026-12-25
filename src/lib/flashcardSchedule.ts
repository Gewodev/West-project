/** Spaced review: each success stretches the previous interval, a miss starts over. */
export type ReviewGrade = 'again' | 'hard' | 'good' | 'easy';

const MINUTE = 60_000;
const DAY = 86_400_000;
const FIRST: Record<ReviewGrade, number> = { again: 10 * MINUTE, hard: DAY, good: 3 * DAY, easy: 7 * DAY };
const GROWTH: Record<ReviewGrade, number> = { again: 0, hard: 1.2, good: 2.2, easy: 3.2 };
const LONGEST = 180 * DAY;

type Reviewed = { lastReviewed?: number; nextReview?: number };

export function reviewInterval(card: Reviewed, grade: ReviewGrade): number {
  const previous = Math.max(0, (card.nextReview || 0) - (card.lastReviewed || 0));
  return Math.min(LONGEST, Math.max(FIRST[grade], previous * GROWTH[grade]));
}

export function intervalLabel(card: Reviewed, grade: ReviewGrade): string {
  const ms = reviewInterval(card, grade);
  if (ms < DAY) return `${Math.round(ms / MINUTE)} min`;
  const days = Math.round(ms / DAY);
  if (days < 30) return days === 1 ? '1 día' : `${days} días`;
  const months = Math.round(days / 30);
  return months === 1 ? '1 mes' : `${months} meses`;
}
