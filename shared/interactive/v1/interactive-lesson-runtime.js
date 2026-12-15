import { createInteractiveRuntime } from './interactive-runtime.js';
import { createInteractiveLessonUI, createLessonPdf, captureWorksheetJpeg } from './interactive-lesson-ui.js';
import { createResultChannel } from './realtime-result-queue.js';
export { createLessonPdf, captureWorksheetJpeg };

// The page supplies exercise-specific data, surfaces and room actions; the
// runtime owns auth/transport, reusable controls, and an opt-in result outbox.
export function createInteractiveLessonRuntime({ ui = {}, results = false, pdf = false, ...options } = {}) {
  const technical = createInteractiveRuntime(options);
  let visual = null, resultChannel = null, lessonPdf = null, disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    lessonPdf?.dispose();
    resultChannel?.dispose();
    try { visual?.dispose(); } finally { technical.dispose(); }
  }
  try {
    lessonPdf = pdf === false ? null : createLessonPdf(pdf);
    resultChannel = results === false ? null : createResultChannel(technical.data, results, () => disposed);
    visual = ui === false ? null : createInteractiveLessonUI(ui);
  } catch (error) {
    dispose();
    throw error;
  }
  return { data: technical.data, realtime: technical.realtime, ui: visual, results: resultChannel, pdf: lessonPdf, dispose };
}
