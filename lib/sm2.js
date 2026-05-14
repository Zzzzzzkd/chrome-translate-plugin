// lib/sm2.js — SM-2 间隔重复算法

/**
 * SM-2 算法核心
 * @param {object} sm2State - 当前 SM-2 状态 {repetition, easeFactor, interval}
 * @param {number} quality - 用户评分 0-5
 *   简化映射：不记得=1, 有印象=3, 记住了=5
 * @returns {object} 更新后的 SM-2 状态
 */
export function calculateSM2(sm2State, quality) {
  let { repetition, easeFactor, interval } = sm2State;

  if (quality >= 3) {
    // 答对：递增间隔
    if (repetition === 0) {
      interval = 1;
    } else if (repetition === 1) {
      interval = 6;
    } else {
      interval = Math.round(interval * easeFactor);
    }
    repetition += 1;
  } else {
    // 答错：重置
    repetition = 0;
    interval = 1;
  }

  // 更新难度因子（最低 1.3）
  easeFactor = Math.max(
    1.3,
    easeFactor + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02))
  );

  const nextReviewAt = Date.now() + interval * 24 * 60 * 60 * 1000;

  return {
    repetition,
    easeFactor: Math.round(easeFactor * 100) / 100,
    interval,
    nextReviewAt,
    lastReviewAt: Date.now()
  };
}

/**
 * 创建初始 SM-2 状态
 */
export function createInitialSM2() {
  return {
    repetition: 0,
    easeFactor: 2.5,
    interval: 0,
    nextReviewAt: Date.now(),
    lastReviewAt: null
  };
}

/**
 * 从答题时间映射 quality 值（用于选择题）
 * @param {boolean} correct - 是否答对
 * @param {number} timeMs - 答题耗时(毫秒)
 */
export function mapQuality(correct, timeMs) {
  if (!correct) return 1;
  if (timeMs <= 5000) return 5; // 5秒内答对 → 完全记住
  return 3; // 答对但犹豫
}
