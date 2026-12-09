/** Turns Supabase auth/credit errors into short Korean messages. */
export function readableError(message: string): string {
  const text = message.toLowerCase();
  if (text.includes('invalid login credentials')) return '이메일 또는 비밀번호가 맞지 않습니다.';
  if (text.includes('user already registered')) return '이미 가입된 이메일입니다. 로그인해 주세요.';
  if (text.includes('password should be at least')) return '비밀번호는 6자 이상이어야 합니다.';
  if (text.includes('unable to validate email')) return '이메일 형식을 확인해 주세요.';
  if (text.includes('email not confirmed')) return '이메일 인증을 먼저 완료해 주세요.';
  if (text.includes('insufficient_credits')) return '크레딧이 부족합니다.';
  return message;
}
