export interface MathChallenge {
  prompt: string;
  answer: number;
}

function randomInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

export function generateMathChallenge(): MathChallenge {
  const useMultiplication = Math.random() < 0.55;

  if (useMultiplication) {
    const a = randomInt(4, 9);
    const b = randomInt(4, 9);
    return {
      prompt: `${a} × ${b} = ?`,
      answer: a * b,
    };
  }

  const a = randomInt(18, 49);
  const b = randomInt(12, 39);
  return {
    prompt: `${a} + ${b} = ?`,
    answer: a + b,
  };
}
