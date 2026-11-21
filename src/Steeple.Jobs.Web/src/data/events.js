// The client events of design §12, sent through the shared batcher. A name
// the batcher or the API does not list yet is dropped there, by design.

import { track } from '@steeple-data/analytics.js';

export const boardViewed = (roles) => track('job_board_viewed', { roles });
export const roleViewed = (slug, from) => track('job_viewed', { slug, from });
export const whereChanged = (kind, via) => track('job_where_changed', { kind, via });
export const filterChanged = (group, count) => track('job_filter_changed', { group, count });
export const mapFocused = (kind, level) => track('job_map_focused', { kind, level });
export const viewSwitched = (view) => track('job_view_switched', { view });
export const roleShared = (slug, how) => track('job_shared', { slug, how });
export const applyStarted = (slug) => track('job_apply_started', { slug });
export const postStarted = (how) => track('job_post_started', { how });
export const postStepViewed = (step) => track('job_post_step_viewed', { step });
export const questionShown = (form, question) => track('job_question_shown', { form, question });
export const questionLeft = (form, question) => track('job_question_left', { form, question });
