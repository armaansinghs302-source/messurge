export const CREATOR_NICHES = [
  'Tech',
  'Cars',
  'Edits',
  'Motivation',
  'Fitness',
  'Gaming',
  'Business',
  'Music',
  'Lifestyle',
  'Art',
] as const;

export type CreatorNiche = (typeof CREATOR_NICHES)[number];
