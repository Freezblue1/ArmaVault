import {
  choice, date, multiChoice, multiText, num, rich, ref, roleChoice, rows, text, type BuiltinGroup,
} from './dsl';

/** Groups shared by vehicle types and reused by reference types (§7.6). */
export const SHARED_GROUPS: BuiltinGroup[] = [
  {
    key: 'identity',
    label: 'Identity',
    fields: [
      multiText('alt_names', 'Alternate names / designations'),
      text('nickname', 'Nickname'),
    ],
  },
  {
    key: 'origin',
    label: 'Origin',
    fields: [
      multiChoice('nations', 'Nations of origin', 'nations'),
      multiChoice('manufacturers', 'Manufacturers', 'manufacturers'),
      multiChoice('designers', 'Designers', 'designers'),
      choice('family', 'Family / lineage', 'families'),
      roleChoice('role', 'Role / class'),
      multiChoice('eras', 'Era / generation', 'eras'),
    ],
  },
  {
    key: 'service',
    label: 'Service',
    fields: [
      date('design_start', 'Design start'),
      date('first_prototype', 'First prototype'),
      date('service_entry', 'Service entry'),
      date('retirement', 'Retirement'),
      choice('service_status', 'Service status', 'service_status'),
      num('number_built', 'Number built', 'count'),
      rows('operators', 'Operators', [
        choice('nation', 'Nation', 'nations'),
        date('from', 'From'),
        date('to', 'To'),
        text('notes', 'Notes'),
      ]),
    ],
  },
  {
    key: 'history',
    label: 'History',
    fields: [rich('history', 'History')],
  },
  {
    key: 'track_record',
    label: 'Track record',
    fields: [
      rows('engagements', 'Engagements', [
        ref('conflict', 'Conflict / battle', ['conflict']),
        date('date_from', 'From'),
        date('date_to', 'To'),
        text('place', 'Place'),
        choice('outcome', 'Outcome', 'outcomes'),
        text('notes', 'Notes'),
      ]),
      rich('assessment', 'Assessment'),
    ],
  },
  {
    key: 'assessment',
    label: 'Assessment',
    fields: [
      multiText('strengths', 'Strengths'),
      multiText('weaknesses', 'Weaknesses'),
      num('rating', 'My rating (0–10)', 'count', { precision: 1, help: '0 to 10, half steps allowed', better: 'higher' }),
      rich('personal_notes', 'Personal notes'),
    ],
  },
];
