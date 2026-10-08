/** Only explicitly recorded user input may be displayed or copied. Never fall back to the model prompt. */
export function getUserPrompt(task: { user_prompt?: string | null; feature_id?: string | null; user_prompt_source?: string }): string {
  // Canvas historically mislabeled generated instructions as user input. Fail closed for those records.
  if (task.feature_id === 'design-canvas' && task.user_prompt_source !== 'user') return ''
  return typeof task.user_prompt === 'string' ? task.user_prompt : ''
}
