// The view-order helpers live in @recall/contracts so the API can rebuild exactly what the screen shows
// (the AI explanation prompt); this module keeps the web's import path.
export {
  answerInLabels,
  onScreenQuestion,
  viewBank,
  viewCategorize,
  viewChoices,
  viewClozeOptions,
  viewMatchingRight,
  viewMatrixRows,
  viewOrderingStart,
  viewParsonsPool,
  viewStatements,
  viewTwoTier,
} from '@recall/contracts';
