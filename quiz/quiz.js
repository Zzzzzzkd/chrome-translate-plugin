// quiz/quiz.js — 强化测验逻辑（闪卡 + 选择题）

(async function () {
  'use strict';

  let currentMode = 'flashcard'; // 'flashcard' | 'choice'
  let quizItems = [];
  let currentIndex = 0;
  let stats = { total: 0, correct: 0, wrong: 0 };
  let choiceStartTime = 0;
  let allIndexItems = []; // 全部索引（用于生成干扰项）

  // ========== 初始化 ==========

  await loadData();

  // 模式切换
  document.querySelectorAll('.tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      currentMode = tab.dataset.mode;
      resetQuiz();
    });
  });

  // 闪卡事件
  document.getElementById('flashcard').addEventListener('click', () => {
    document.getElementById('flashcardInner').classList.toggle('flipped');
  });

  document.getElementById('btnForget').addEventListener('click', () => rateFlashcard(1));
  document.getElementById('btnFuzzy').addEventListener('click', () => rateFlashcard(3));
  document.getElementById('btnKnow').addEventListener('click', () => rateFlashcard(5));

  // 选择题下一题
  document.getElementById('choiceNext').addEventListener('click', nextQuestion);

  // 重新开始
  document.getElementById('restartBtn').addEventListener('click', async () => {
    await loadData();
    resetQuiz();
  });

  // ========== 数据加载 ==========

  async function loadData() {
    const dueRes = await chrome.runtime.sendMessage({ action: 'getDueItems', limit: 20 });
    const indexRes = await chrome.runtime.sendMessage({ action: 'getHistoryIndex' });

    quizItems = dueRes.success ? dueRes.data : [];
    allIndexItems = indexRes.success ? indexRes.data : [];

    // 打乱顺序
    shuffleArray(quizItems);

    currentIndex = 0;
    stats = { total: 0, correct: 0, wrong: 0 };

    if (quizItems.length === 0) {
      showState('emptyState');
    } else {
      resetQuiz();
    }
  }

  function resetQuiz() {
    currentIndex = 0;
    stats = { total: 0, correct: 0, wrong: 0 };

    if (quizItems.length === 0) {
      showState('emptyState');
      return;
    }

    updateProgress();
    if (currentMode === 'flashcard') {
      showState('flashcardArea');
      showFlashcard();
    } else {
      showState('choiceArea');
      showChoice();
    }
  }

  // ========== 状态管理 ==========

  function showState(stateId) {
    ['emptyState', 'flashcardArea', 'choiceArea', 'completeState'].forEach(id => {
      document.getElementById(id).style.display = id === stateId ? 'block' : 'none';
    });
  }

  function updateProgress() {
    document.getElementById('progressText').textContent =
      `${currentIndex + 1} / ${quizItems.length}`;
  }

  // ========== 闪卡模式 ==========

  function showFlashcard() {
    if (currentIndex >= quizItems.length) {
      showComplete();
      return;
    }

    const item = quizItems[currentIndex];
    document.getElementById('cardWord').textContent = item.sourceText;
    document.getElementById('cardTranslation').textContent = item.translation;
    document.getElementById('cardGrammar').textContent = item.grammar || '';
    document.getElementById('cardUsage').textContent = item.usage || '';

    // 重置翻转状态
    document.getElementById('flashcardInner').classList.remove('flipped');
    updateProgress();
  }

  async function rateFlashcard(quality) {
    const item = quizItems[currentIndex];
    stats.total++;
    if (quality >= 3) {
      stats.correct++;
    } else {
      stats.wrong++;
    }

    // 计算新的 SM-2 状态
    const newSM2 = calculateSM2(item.sm2, quality);
    await chrome.runtime.sendMessage({
      action: 'updateSM2',
      id: item.id,
      sm2: newSM2
    });

    currentIndex++;
    showFlashcard();
  }

  // ========== 选择题模式 ==========

  function showChoice() {
    if (currentIndex >= quizItems.length) {
      showComplete();
      return;
    }

    const item = quizItems[currentIndex];
    document.getElementById('choiceWord').textContent = item.sourceText;

    // 生成4个选项（1正确 + 3干扰）
    const options = generateOptions(item);
    const optionsEl = document.getElementById('choiceOptions');
    optionsEl.innerHTML = '';

    options.forEach((opt, i) => {
      const btn = document.createElement('div');
      btn.className = 'choice-option';
      btn.textContent = opt.text;
      btn.dataset.correct = opt.isCorrect ? '1' : '0';
      btn.addEventListener('click', () => onChoiceSelect(btn, opt.isCorrect, item));
      optionsEl.appendChild(btn);
    });

    document.getElementById('choiceFeedback').style.display = 'none';
    document.getElementById('choiceNext').style.display = 'none';
    choiceStartTime = Date.now();
    updateProgress();
  }

  async function onChoiceSelect(btnEl, isCorrect, item) {
    const timeMs = Date.now() - choiceStartTime;
    const allOptions = document.querySelectorAll('.choice-option');

    // 禁用所有选项
    allOptions.forEach(opt => {
      opt.classList.add('disabled');
      if (opt.dataset.correct === '1') {
        opt.classList.add('correct');
      }
    });

    if (!isCorrect) {
      btnEl.classList.add('wrong');
    }

    // 显示反馈
    const feedback = document.getElementById('choiceFeedback');
    feedback.style.display = 'block';
    if (isCorrect) {
      feedback.className = 'choice-feedback correct';
      feedback.textContent = '正确!';
      stats.correct++;
    } else {
      feedback.className = 'choice-feedback wrong';
      feedback.textContent = `正确答案: ${item.translation}`;
      stats.wrong++;
    }
    stats.total++;

    // 更新 SM-2
    const quality = mapQuality(isCorrect, timeMs);
    const newSM2 = calculateSM2(item.sm2, quality);
    await chrome.runtime.sendMessage({
      action: 'updateSM2',
      id: item.id,
      sm2: newSM2
    });

    document.getElementById('choiceNext').style.display = 'block';
  }

  function nextQuestion() {
    currentIndex++;
    showChoice();
  }

  function generateOptions(correctItem) {
    const options = [{ text: correctItem.translation, isCorrect: true }];

    // 从其他记录中选干扰项
    const others = allIndexItems.filter(
      item => item.id !== correctItem.id && item.translation
    );
    shuffleArray(others);

    for (let i = 0; i < Math.min(3, others.length); i++) {
      options.push({ text: others[i].translation, isCorrect: false });
    }

    // 如果干扰项不足3个，补充固定选项
    while (options.length < 4) {
      options.push({ text: '（无其他选项）', isCorrect: false });
    }

    shuffleArray(options);
    return options;
  }

  // ========== 完成 ==========

  function showComplete() {
    showState('completeState');
    document.getElementById('statTotal').textContent = stats.total;
    document.getElementById('statCorrect').textContent = stats.correct;
    document.getElementById('statWrong').textContent = stats.wrong;
  }

  // ========== SM-2 计算（内联避免 module import 问题）==========

  function calculateSM2(sm2State, quality) {
    let { repetition, easeFactor, interval } = sm2State;

    if (quality >= 3) {
      if (repetition === 0) interval = 1;
      else if (repetition === 1) interval = 6;
      else interval = Math.round(interval * easeFactor);
      repetition += 1;
    } else {
      repetition = 0;
      interval = 1;
    }

    easeFactor = Math.max(
      1.3,
      easeFactor + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02))
    );

    return {
      repetition,
      easeFactor: Math.round(easeFactor * 100) / 100,
      interval,
      nextReviewAt: Date.now() + interval * 24 * 60 * 60 * 1000,
      lastReviewAt: Date.now()
    };
  }

  function mapQuality(correct, timeMs) {
    if (!correct) return 1;
    if (timeMs <= 5000) return 5;
    return 3;
  }

  // ========== 工具 ==========

  function shuffleArray(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
  }
})();
