const errors = {
  LOGIN_TAKEN: [409, "Цей логін уже використовується."],
  ALREADY_LINKED: [409, "Telegram уже прив’язано."],
  INVALID_INPUT: [400, "Перевірте заповнені поля."],
  FORBIDDEN: [403, "Недостатньо прав для цієї дії."],
  NOT_FOUND: [404, "Запис не знайдено."],
  DRAFT_EXISTS: [409, "У вас уже є чернетка."],
  INVALID_TRANSITION: [409, "Дія недоступна в поточному стані роботи."],
  REQUEST_ALREADY_LINKED: [409, "Заявку вже прив’язано до роботи."],
  INCOMPATIBLE_TARGET: [409, "Заявка не відповідає об’єкту роботи."],
} as const;

export class WorkflowError extends Error {
  readonly status: number;
  constructor(readonly code: keyof typeof errors, message?: string) {
    super(message ?? errors[code][1]);
    this.name = code;
    this.status = errors[code][0];
  }
}
