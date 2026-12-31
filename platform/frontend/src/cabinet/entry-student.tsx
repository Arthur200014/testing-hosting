// Canonical hosted admission chooses this entry or the native controller before either starts.
// This module has no automatic mount: the admitted cabinet bootstrap supplies its single empty root.
export {mountStudentCabinet} from './student/mount';

// Shared components remain in the sole cabinet entry so Studio, Practice and
// native homework reuse them without an unadmitted common lazy chunk.
export {PracticeMath,renderPracticeMathText} from './shared/practice/math';
export {practiceTextBoundary} from './shared/practice/practice-text';
export {PracticeStatement} from './shared/practice/practice-statement';
export {OrderedTableAnswer} from './shared/practice/OrderedTableAnswer';
export {blankOrderedTable,parseOrderedTableSpec} from './shared/practice/practice-ordered-table';
export {StudioDrawingPractice} from './shared/studio/drawing';
export {studioDrawingLimits,validBoundedStudioInkSnapshot} from './shared/studio/drawing-model';
