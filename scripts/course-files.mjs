// Where the course's own files live (course/README.md).
//
// The course is made from books the owner may use for personal study only: the
// workbook "How to understand 85% of the Qur'an" and three Yaqeen Books lists.
// The repository is public (owner decision 2026-12-19, docs/decision-log.md), so
// these files are not tracked. They live in private-content/course/ on the
// owner's Mac, which Git ignores; .vercelignore lets exactly these three files
// into a deploy from that Mac so the hosted app is built with the course.
//
// Paths are relative to the repository root.

export const COURSE_DIR = 'private-content/course';

export const COURSE_FILES = {
  // The course: lessons, entries, meanings and ayah examples.
  pack: `${COURSE_DIR}/pack.json`,
  // Every word of the Qur'an tied to the course's entries (scripts/link-ayahs.mjs).
  links: `${COURSE_DIR}/ayah-links.json`,
  // The places of the ayahs the Top 50 Verses list ranks (scripts/course-merge-yaqeen.mjs).
  repeated: `${COURSE_DIR}/repeated-ayahs.json`,
};
