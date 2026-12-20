// Points for a correct answer fall steadily while the logo gets clearer: answer at the very start for 200,
// at the last second for 50. Wrong or no answer = 0. Shared by the server (scoring) and the screens ("worth N points").
export const MAX_POINTS = 200;
export const MIN_POINTS = 50;
/** `timeLeft` = fraction of the question time still left (1 = just started, 0 = time is up). */
export const pointsAt = (timeLeft: number) => Math.round(MIN_POINTS + (MAX_POINTS - MIN_POINTS) * Math.min(1, Math.max(0, timeLeft)));
