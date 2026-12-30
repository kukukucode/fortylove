"use client";

export default function AppError({ reset }: { reset: () => void }) {
  return (
    <main>
      <h1>一時的に画面を表示できません</h1>
      <p>時間をおいて再度お試しください。</p>
      <button type="button" onClick={reset}>再試行</button>
    </main>
  );
}
