// Zenith V2 State
const DEFAULT_STATE = {
    studyTime: 0,
    expenses: [], // { id, date, category, desc, amount }
    todos: [],
    routines: [], // { id, title, lastDoneDate }
    notes: [],
    flashcards: [], // { id, front, back }
    milestones: [], // { id, title, date, subtasks: [{id, title, done}] }
    posts: [],
    apiKey: '',
    dashboardLayout: ['w-time', 'w-expenses', 'w-tasks', 'w-calendar']
};

function getState() {
    const stateStr = localStorage.getItem('zenithV2State');
    return stateStr ? JSON.parse(stateStr) : { ...DEFAULT_STATE };
}
function saveState(state) {
    localStorage.setItem('zenithV2State', JSON.stringify(state));
    updateDashboardStats();
}
function getTodayDateStr() { return new Date().toISOString().split('T')[0]; }
function generateId() { return Math.random().toString(36).substr(2, 9); }

// --- Navigation & Timer Pause ---
function switchTab(targetId) {
    document.querySelectorAll('.nav-links li').forEach(l => l.classList.remove('active'));
    document.querySelectorAll('.page-section').forEach(s => s.classList.remove('active'));
    
    const link = document.querySelector(`.nav-links li[data-target="${targetId}"]`);
    if(link) link.classList.add('active');
    
    const section = document.getElementById(targetId);
    if(section) section.classList.add('active');

    // Pause timer if leaving timer tab
    if (targetId !== 'timer' && isRunning) {
        pauseTimer();
    }
}

document.querySelectorAll('.nav-links li').forEach(link => {
    link.addEventListener('click', (e) => {
        const targetId = link.getAttribute('data-target');
        switchTab(targetId);
    });
});

// Pause timer on browser tab switch
document.addEventListener('visibilitychange', () => {
    if (document.hidden && isRunning) {
        pauseTimer();
    }
});

// --- Settings & AI Key ---
let cachedBestModel = null;
async function getBestModel(apiKey) {
    if (cachedBestModel) return cachedBestModel;
    try {
        const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`);
        const data = await res.json();
        if (data.models) {
            const models = data.models.filter(m => m.supportedGenerationMethods.includes('generateContent'));
            const flash = models.find(m => m.name.includes('gemini-1.5-flash'));
            const pro15 = models.find(m => m.name.includes('gemini-1.5-pro'));
            const pro = models.find(m => m.name.includes('gemini-pro'));
            cachedBestModel = (flash || pro15 || pro || models[0]).name.split('models/')[1];
            return cachedBestModel;
        }
    } catch(e) { console.error(e); }
    return 'gemini-1.5-flash';
}

function syncApiKeys() {
    const state = getState();
    document.querySelectorAll('.gemini-key-input').forEach(input => {
        input.value = state.apiKey || '';
    });
}
syncApiKeys();

document.querySelectorAll('.save-api-key-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
        const input = e.target.parentElement.querySelector('.gemini-key-input');
        const key = input.value.trim();
        const state = getState();
        state.apiKey = key;
        saveState(state);
        syncApiKeys();
        alert('API 키가 저장되었습니다.');
    });
});

// --- Quote Widget ---
const quotes = [
    { text: "실패는 잊어라. 하지만 그것이 준 교훈은 절대 잊지 마라.", author: "하버트 개서" },
    { text: "성공의 비결은 단 한 가지, 잘할 수 있는 일에 광적으로 집중하는 것이다.", author: "톰 모나건" },
    { text: "가장 큰 위험은 위험 없는 삶이다.", author: "스티븐 코비" },
    { text: "행동의 가치는 그 행동을 끝까지 이루는 데 있다.", author: "칭기즈칸" },
    { text: "오늘 할 수 있는 일을 내일로 미루지 마라.", author: "벤자민 프랭클린" }
];
function setRandomQuote() {
    const q = quotes[Math.floor(Math.random() * quotes.length)];
    document.getElementById('quoteText').textContent = `"${q.text}"`;
    document.getElementById('quoteAuthor').textContent = `- ${q.author}`;
}
setRandomQuote();
document.getElementById('refreshQuoteBtn').addEventListener('click', setRandomQuote);
document.getElementById('copyQuoteBtn').addEventListener('click', () => {
    navigator.clipboard.writeText(document.getElementById('quoteText').textContent);
    alert('명언이 복사되었습니다.');
});


// --- 1. Dashboard Layout & Widgets ---
const dashboardGrid = document.getElementById('dashboardGrid');
const allWidgetsConfig = {
    'w-time': { html: `<h3><i class="fa-solid fa-clock"></i> 오늘 집중 시간</h3><div class="widget-content big-number" id="dashTotalTime">0시간 0분</div><div id="dashYesterdayTime" style="font-size:12px; color:var(--text-muted); margin-top:8px;">어제: 0시간 0분</div>` },
    'w-expenses': { html: `<h3><i class="fa-solid fa-wallet"></i> 이번 달 지출 요약</h3><div class="expense-stats"><div><span>오늘</span><strong id="expToday">0원</strong></div><div><span>이번 주</span><strong id="expWeek">0원</strong></div><div><span>이번 달</span><strong id="expMonth">0원</strong></div></div>` },
    'w-tasks': { html: `<h3><i class="fa-solid fa-list-check"></i> 오늘 남은 할 일</h3><div class="widget-content big-number" id="dashRemainingTasks">0개</div>` },
    'w-routines': { html: `<h3><i class="fa-solid fa-repeat"></i> 오늘의 루틴</h3><ul id="dashRoutineList" class="routine-list" style="margin-top:12px;"></ul>` },
    'w-milestones': { html: `<h3><i class="fa-solid fa-route"></i> 현재 목표</h3><div id="dashMilestonesList" style="display:flex; flex-direction:column; gap:12px; margin-top:12px;"></div><div style="display:flex; gap:8px; margin-top:12px;"><input type="text" id="dashMsQuickInput" placeholder="새 목표 빠른 추가..." style="flex:1; padding:6px 10px; font-size:12px;"><button class="primary-btn" style="padding:6px 12px; font-size:12px;" onclick="addQuickMilestone()">추가</button></div>` },
    'w-tools-link': { html: `<div style="height:100%; display:flex; flex-direction:column; align-items:center; justify-content:center; cursor:pointer;" onclick="switchTab('tools')"><i class="fa-solid fa-toolbox" style="font-size:32px; color:var(--accent-purple); margin-bottom:12px;"></i><h3 style="margin:0;">미니 도구 바로가기</h3></div>` },
    'w-community-link': { html: `<div style="height:100%; display:flex; flex-direction:column; align-items:center; justify-content:center; cursor:pointer;" onclick="switchTab('community')"><i class="fa-solid fa-users" style="font-size:32px; color:var(--accent-green); margin-bottom:12px;"></i><h3 style="margin:0;">커뮤니티 바로가기</h3></div>` },
    'w-calendar': { classes: 'span-2', html: `<h3><i class="fa-regular fa-calendar"></i> 이번 달 일정</h3><div id="calendarHeader" class="calendar-header"><button id="dashPrevMonth"><i class="fa-solid fa-chevron-left"></i></button><span id="currentMonthLabel"></span><button id="dashNextMonth"><i class="fa-solid fa-chevron-right"></i></button></div><div class="calendar-grid"><div class="cal-day-header">일</div><div class="cal-day-header">월</div><div class="cal-day-header">화</div><div class="cal-day-header">수</div><div class="cal-day-header">목</div><div class="cal-day-header">금</div><div class="cal-day-header">토</div><div id="calendarDays" class="cal-days"></div></div>` }
};

let isEditingDashboard = false;

function renderDashboardLayout() {
    const state = getState();
    dashboardGrid.innerHTML = '';
    
    if(!state.dashboardLayout.includes('w-routines') && !state.migratedV3) {
        state.dashboardLayout.splice(3, 0, 'w-routines', 'w-milestones', 'w-tools-link', 'w-community-link');
        state.migratedV3 = true;
        saveState(state);
    }
    
    state.dashboardLayout.forEach(wId => {
        if(!allWidgetsConfig[wId]) return;
        const w = document.createElement('div');
        w.className = `widget glass-panel ${allWidgetsConfig[wId].classes || ''}`;
        w.setAttribute('data-id', wId);
        w.innerHTML = allWidgetsConfig[wId].html + `<button class="remove-widget-btn" onclick="removeWidget('${wId}')"><i class="fa-solid fa-times"></i></button>`;
        dashboardGrid.appendChild(w);
    });

    setupDashboardDragDrop();
    updateDashboardStats();
}

function setupDashboardDragDrop() {
    let draggedItem = null;
    document.querySelectorAll('.widget').forEach(widget => {
        widget.addEventListener('dragstart', (e) => {
            if(!isEditingDashboard) { e.preventDefault(); return; }
            draggedItem = widget;
            setTimeout(() => widget.classList.add('dragging'), 0);
        });
        widget.addEventListener('dragend', () => {
            draggedItem.classList.remove('dragging');
            draggedItem = null;
            // Save order
            const newOrder = [...dashboardGrid.querySelectorAll('.widget')].map(w => w.getAttribute('data-id'));
            const state = getState();
            state.dashboardLayout = newOrder;
            saveState(state);
        });
    });

    dashboardGrid.addEventListener('dragover', (e) => {
        if(!isEditingDashboard) return;
        e.preventDefault();
        const afterElement = getDragAfterElement(dashboardGrid, e.clientY);
        const dragging = document.querySelector('.dragging');
        if (afterElement == null) dashboardGrid.appendChild(dragging);
        else dashboardGrid.insertBefore(dragging, afterElement);
    });
}
function getDragAfterElement(container, y) {
    const draggableElements = [...container.querySelectorAll('.widget:not(.dragging)')];
    return draggableElements.reduce((closest, child) => {
        const box = child.getBoundingClientRect();
        const offset = y - box.top - box.height / 2;
        if (offset < 0 && offset > closest.offset) return { offset: offset, element: child };
        else return closest;
    }, { offset: Number.NEGATIVE_INFINITY }).element;
}

document.getElementById('editDashboardBtn').addEventListener('click', (e) => {
    isEditingDashboard = !isEditingDashboard;
    const btn = e.target;
    if(isEditingDashboard) {
        btn.innerHTML = `<i class="fa-solid fa-check"></i> 편집 완료`;
        btn.style.background = 'var(--accent-green)';
        dashboardGrid.classList.add('editing');
        document.querySelectorAll('.widget').forEach(w => w.setAttribute('draggable', 'true'));
        document.getElementById('addWidgetsPanel').style.display = 'block';
        renderAvailableWidgets();
    } else {
        btn.innerHTML = `<i class="fa-solid fa-pen"></i> 대시보드 편집`;
        btn.style.background = 'var(--accent)';
        dashboardGrid.classList.remove('editing');
        document.querySelectorAll('.widget').forEach(w => w.removeAttribute('draggable'));
        document.getElementById('addWidgetsPanel').style.display = 'none';
    }
});

window.removeWidget = (id) => {
    if(!isEditingDashboard) return;
    const state = getState();
    state.dashboardLayout = state.dashboardLayout.filter(wId => wId !== id);
    saveState(state);
    renderDashboardLayout();
    renderAvailableWidgets();
};

function renderAvailableWidgets() {
    const state = getState();
    const list = document.getElementById('availableWidgetsList');
    list.innerHTML = '';
    Object.keys(allWidgetsConfig).forEach(wId => {
        if(!state.dashboardLayout.includes(wId)) {
            const b = document.createElement('button');
            b.className = 'primary-btn';
            b.textContent = `+ ${wId.replace('w-', '')} 추가`;
            b.onclick = () => {
                state.dashboardLayout.push(wId);
                saveState(state);
                renderDashboardLayout();
                renderAvailableWidgets();
            };
            list.appendChild(b);
        }
    });
}

// Dashboard Calendar logic
let dashCalDate = new Date();
function renderDashCalendar() {
    if(!document.getElementById('currentMonthLabel')) return; // Widget might be removed
    const year = dashCalDate.getFullYear();
    const month = dashCalDate.getMonth();
    document.getElementById('currentMonthLabel').textContent = `${year}년 ${month + 1}월`;
    
    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const calendarDays = document.getElementById('calendarDays');
    calendarDays.innerHTML = '';
    
    const state = getState();
    for (let i = 0; i < firstDay; i++) calendarDays.appendChild(document.createElement('div'));
    
    for (let i = 1; i <= daysInMonth; i++) {
        const dayDiv = document.createElement('div');
        dayDiv.className = 'cal-day glass-panel';
        dayDiv.textContent = i;
        const dateStr = `${year}-${String(month+1).padStart(2, '0')}-${String(i).padStart(2, '0')}`;
        
        if (dateStr === getTodayDateStr()) dayDiv.classList.add('today');
        
        const dayTodos = state.todos.filter(t => t.date === dateStr);
        if (dayTodos.length > 0) {
            dayDiv.classList.add('has-event');
            dayDiv.onclick = () => showTaskModal(dateStr, dayTodos);
        }
        calendarDays.appendChild(dayDiv);
    }
}

// Global delegated event for dashboard cal buttons (since they get re-rendered)
document.addEventListener('click', (e) => {
    if(e.target.closest('#dashPrevMonth')) { dashCalDate.setMonth(dashCalDate.getMonth() - 1); renderDashCalendar(); }
    if(e.target.closest('#dashNextMonth')) { dashCalDate.setMonth(dashCalDate.getMonth() + 1); renderDashCalendar(); }
});

function showTaskModal(dateStr, tasks) {
    document.getElementById('modalDateTitle').textContent = `${dateStr} 일정`;
    const list = document.getElementById('modalTaskList');
    list.innerHTML = '';
    tasks.forEach(t => {
        list.innerHTML += `<li class="todo-item glass-panel" style="padding:10px; margin-bottom:8px;">${t.title}</li>`;
    });
    document.getElementById('taskModal').style.display = 'flex';
}
document.getElementById('closeModalBtn').addEventListener('click', () => {
    document.getElementById('taskModal').style.display = 'none';
});

function updateDashboardStats() {
    const state = getState();
    
    if(document.getElementById('dashTotalTime')) {
        const hours = Math.floor((state.studyTime || 0) / 3600);
        const mins = Math.floor(((state.studyTime || 0) % 3600) / 60);
        document.getElementById('dashTotalTime').textContent = `${hours}시간 ${mins}분`;
        if(document.getElementById('dashYesterdayTime')) {
            const yHours = Math.floor((state.yesterdayStudyTime || 0) / 3600);
            const yMins = Math.floor(((state.yesterdayStudyTime || 0) % 3600) / 60);
            document.getElementById('dashYesterdayTime').textContent = `어제: ${yHours}시간 ${yMins}분`;
        }
    }
    if(document.getElementById('dashRemainingTasks')) {
        const todayTodos = state.todos.filter(t => t.date === getTodayDateStr() || !t.date);
        document.getElementById('dashRemainingTasks').textContent = `${todayTodos.length}개`;
    }
    if(document.getElementById('expToday')) {
        const today = new Date();
        let dTotal = 0, wTotal = 0, mTotal = 0;
        state.expenses.forEach(exp => {
            const expDate = new Date(exp.date);
            if (exp.date === getTodayDateStr()) dTotal += exp.amount;
            if (expDate.getMonth() === today.getMonth() && expDate.getFullYear() === today.getFullYear()) mTotal += exp.amount;
            const diffTime = Math.abs(today - expDate);
            const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24)); 
            if (diffDays <= 7) wTotal += exp.amount;
        });
        document.getElementById('expToday').textContent = `${dTotal.toLocaleString()}원`;
        document.getElementById('expWeek').textContent = `${wTotal.toLocaleString()}원`;
        document.getElementById('expMonth').textContent = `${mTotal.toLocaleString()}원`;
    }
    
    // Dashboard Routines
    if(document.getElementById('dashRoutineList')) {
        const list = document.getElementById('dashRoutineList');
        list.innerHTML = '';
        if(state.routines.length === 0) list.innerHTML = '<li style="font-size:12px; color:var(--text-muted);">등록된 루틴이 없습니다.</li>';
        state.routines.forEach(r => {
            const isDone = r.lastDoneDate === getTodayDateStr();
            list.innerHTML += `
                <li class="routine-item ${isDone ? 'done' : ''}" style="padding:8px; margin-bottom:4px;">
                    <div style="display:flex; align-items:center; gap:8px;">
                        <input type="checkbox" ${isDone ? 'checked' : ''} onchange="toggleRoutine('${r.id}')">
                        <span style="font-size:14px;">${r.title}</span>
                    </div>
                </li>
            `;
        });
    }

    // Dashboard Milestones
    if(document.getElementById('dashMilestonesList')) {
        const list = document.getElementById('dashMilestonesList');
        list.innerHTML = '';
        if(state.milestones.length === 0) list.innerHTML = '<div style="font-size:12px; color:var(--text-muted);">등록된 목표가 없습니다.</div>';
        
        // Show up to 3 milestones
        state.milestones.slice(0, 3).forEach(m => {
            list.innerHTML += `
                <div class="glass-panel" style="padding:12px; border-left: 3px solid var(--accent-purple); background: rgba(0,0,0,0.2);">
                    <div style="font-size:14px; font-weight:bold; color:var(--text-main);">${m.title}</div>
                    ${m.date ? `<div style="font-size:11px; color:var(--text-muted); margin-top:4px;">목표일: ${m.date}</div>` : ''}
                </div>
            `;
        });
    }
    
    renderDashCalendar();
    renderTodos();
    renderRoutines();
    renderExpenseCalendar();
}


// --- 2. Routines & Todo ---
document.getElementById('addRoutineBtn').addEventListener('click', () => {
    const title = document.getElementById('routineInput').value.trim();
    if(!title) return;
    const state = getState();
    state.routines.push({ id: generateId(), title, lastDoneDate: null });
    saveState(state);
    document.getElementById('routineInput').value = '';
});
window.toggleRoutine = (id) => {
    const state = getState();
    const r = state.routines.find(x => x.id === id);
    if(r.lastDoneDate === getTodayDateStr()) r.lastDoneDate = null;
    else r.lastDoneDate = getTodayDateStr();
    saveState(state);
};
window.deleteRoutine = (id) => {
    const state = getState();
    state.routines = state.routines.filter(x => x.id !== id);
    saveState(state);
}
function renderRoutines() {
    const state = getState();
    const list = document.getElementById('routineList');
    list.innerHTML = '';
    state.routines.forEach(r => {
        const isDone = r.lastDoneDate === getTodayDateStr();
        list.innerHTML += `
            <li class="routine-item ${isDone ? 'done' : ''}">
                <div style="display:flex; align-items:center; gap:8px;">
                    <input type="checkbox" ${isDone ? 'checked' : ''} onchange="toggleRoutine('${r.id}')">
                    <span>${r.title}</span>
                </div>
                <button class="delete-btn" onclick="deleteRoutine('${r.id}')"><i class="fa-solid fa-trash"></i></button>
            </li>
        `;
    });
}

document.getElementById('todoTitle').addEventListener('input', (e) => {
    const title = e.target.value;
    const fb = document.getElementById('todoFeedback');
    fb.textContent = title.length > 0 ? `'${title}' 할 일을 등록할 준비가 되었습니다!` : '';
});
let currentSort = 'deadline';
document.querySelectorAll('.todo-sort-controls button').forEach(btn => {
    btn.addEventListener('click', (e) => {
        document.querySelectorAll('.todo-sort-controls button').forEach(b => b.classList.remove('active'));
        e.target.classList.add('active');
        currentSort = e.target.getAttribute('data-sort');
        renderTodos();
    });
});
document.getElementById('addTodoBtn').addEventListener('click', () => {
    const title = document.getElementById('todoTitle').value.trim();
    if (!title) return;
    const state = getState();
    state.todos.push({ id: generateId(), title, date: document.getElementById('todoDate').value, importance: parseInt(document.getElementById('todoImportance').value), createdAt: Date.now() });
    saveState(state);
    document.getElementById('todoTitle').value = '';
    document.getElementById('todoFeedback').textContent = '';
});
function renderTodos() {
    const list = document.getElementById('todoList');
    list.innerHTML = '';
    const state = getState();
    let sortedTodos = [...state.todos];
    if (currentSort === 'deadline') {
        sortedTodos.sort((a, b) => {
            if(!a.date) return 1; if(!b.date) return -1;
            return new Date(a.date) - new Date(b.date);
        });
    } else sortedTodos.sort((a, b) => a.importance - b.importance);
    
    sortedTodos.forEach(todo => {
        let impClass = todo.importance === 1 ? 'high' : (todo.importance === 2 ? 'medium' : 'low');
        let dDayText = '';
        if (todo.date) {
            const diffDays = Math.ceil((new Date(todo.date).setHours(0,0,0,0) - new Date().setHours(0,0,0,0)) / (1000 * 60 * 60 * 24));
            if (diffDays === 0) dDayText = 'D-Day';
            else if (diffDays > 0) dDayText = `D-${diffDays}`;
            else dDayText = `D+${Math.abs(diffDays)}`;
        }
        list.innerHTML += `
            <li class="todo-item glass-panel ${impClass}">
                <div class="todo-info">
                    <div class="todo-title">${todo.title}</div>
                    <div class="todo-meta"><span class="d-day">${dDayText}</span><span>${todo.date || '날짜 없음'}</span></div>
                </div>
                <button class="delete-btn" onclick="deleteTodo('${todo.id}')"><i class="fa-solid fa-trash"></i></button>
            </li>`;
    });
}
window.deleteTodo = (id) => {
    const state = getState();
    state.todos = state.todos.filter(t => t.id !== id);
    saveState(state);
};

// --- 3. Timer ---
let timerInterval, remainingTime = 25 * 60, isRunning = false, endTime = null;
const timeDisplay = document.getElementById('timeDisplay');
function updateTimerDisplay() {
    const h = Math.floor(remainingTime / 3600);
    const m = Math.floor((remainingTime % 3600) / 60);
    const s = remainingTime % 60;
    timeDisplay.textContent = h > 0 ? `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
function playAlarm() {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator(); const gain = ctx.createGain();
    osc.connect(gain); gain.connect(ctx.destination);
    osc.type = 'sine'; osc.frequency.setValueAtTime(880, ctx.currentTime); 
    gain.gain.setValueAtTime(1, ctx.currentTime); gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 1.5);
    osc.start(ctx.currentTime); osc.stop(ctx.currentTime + 1.5);
}
document.getElementById('startTimerBtn').addEventListener('click', () => {
    if (isRunning) return;
    isRunning = true;
    endTime = Date.now() + (remainingTime * 1000);
    timerInterval = setInterval(() => {
        remainingTime = Math.round((endTime - Date.now()) / 1000);
        if (remainingTime <= 0) {
            pauseTimer();
            remainingTime = 0;
            updateTimerDisplay();
            playAlarm();
            const state = getState();
            state.studyTime += (parseInt(document.getElementById('customTimeInput').value) || 25) * 60; 
            saveState(state);
            alert('학습 시간이 대시보드에 기록되었습니다.');
        } else updateTimerDisplay();
    }, 500);
});
function pauseTimer() {
    isRunning = false;
    clearInterval(timerInterval);
}
document.getElementById('pauseTimerBtn').addEventListener('click', pauseTimer);
document.getElementById('resetTimerBtn').addEventListener('click', () => {
    pauseTimer();
    remainingTime = (parseInt(document.getElementById('customTimeInput').value) || 25) * 60;
    updateTimerDisplay();
});
document.getElementById('setCustomTimeBtn').addEventListener('click', () => {
    if (isRunning) return alert("진행 중인 타이머를 멈추고 변경해주세요.");
    let mins = Math.max(1, Math.min(720, parseInt(document.getElementById('customTimeInput').value)));
    document.getElementById('customTimeInput').value = mins;
    remainingTime = mins * 60;
    updateTimerDisplay();
});

// --- 4. Expenses Calendar ---
document.getElementById('addDetailedExpenseBtn').addEventListener('click', () => {
    const date = document.getElementById('expInputDate').value || getTodayDateStr();
    const category = document.getElementById('expInputCategory').value;
    const desc = document.getElementById('expInputDesc').value.trim();
    const amount = parseInt(document.getElementById('expInputAmount').value);
    if(!desc || !amount) return alert('내용과 금액을 입력해주세요.');
    
    const state = getState();
    state.expenses.push({ id: generateId(), date, category, desc, amount });
    saveState(state);
    
    document.getElementById('expInputDesc').value = '';
    document.getElementById('expInputAmount').value = '';
});

let expCalDate = new Date();
function renderExpenseCalendar() {
    const year = expCalDate.getFullYear();
    const month = expCalDate.getMonth();
    document.getElementById('expCurrentMonthLabel').textContent = `${year}년 ${month + 1}월`;
    
    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cal = document.getElementById('expenseCalendarDays');
    cal.innerHTML = '';
    
    const state = getState();
    for (let i = 0; i < firstDay; i++) cal.appendChild(document.createElement('div'));
    
    for (let i = 1; i <= daysInMonth; i++) {
        const dayDiv = document.createElement('div');
        dayDiv.className = 'cal-day';
        const dateStr = `${year}-${String(month+1).padStart(2, '0')}-${String(i).padStart(2, '0')}`;
        
        dayDiv.innerHTML = `<strong>${i}</strong>`;
        if (dateStr === getTodayDateStr()) dayDiv.style.border = "1px solid var(--accent)";
        
        const dayExps = state.expenses.filter(e => e.date === dateStr);
        let total = 0;
        dayExps.forEach(e => {
            total += e.amount;
            dayDiv.innerHTML += `<div class="exp-item-label cat-${e.category.split('/')[0]}"><span>${e.desc}</span><span>${e.amount}</span><button onclick="deleteExp(event, '${e.id}')" style="background:none;border:none;color:inherit;font-size:8px;">x</button></div>`;
        });
        if(total > 0) {
            dayDiv.innerHTML += `<div style="text-align:right; font-size:10px; font-weight:bold; color:var(--accent-red); margin-top:4px;">-${total.toLocaleString()}</div>`;
        }
        
        cal.appendChild(dayDiv);
    }
}
window.deleteExp = (e, id) => {
    e.stopPropagation();
    const state = getState();
    state.expenses = state.expenses.filter(x => x.id !== id);
    saveState(state);
};
document.getElementById('expPrevMonth').addEventListener('click', () => { expCalDate.setMonth(expCalDate.getMonth() - 1); renderExpenseCalendar(); });
document.getElementById('expNextMonth').addEventListener('click', () => { expCalDate.setMonth(expCalDate.getMonth() + 1); renderExpenseCalendar(); });


// --- 5. AI Notes (Real + Pseudo) ---
document.getElementById('saveNoteBtn').addEventListener('click', async () => {
    const title = document.getElementById('noteTitle').value.trim() || '제목 없는 노트';
    const content = document.getElementById('noteContent').value.trim();
    if (!content) return;

    document.getElementById('aiLoadingPanel').style.display = 'block';
    
    let summaryList = [];
    let quizzes = [];
    const state = getState();

    if (state.apiKey) {
        // Real AI via Gemini API Rest Call
        try {
            const prompt = `다음 내용을 바탕으로 '3줄 요약'과 '단답형 미니 퀴즈 3문제(정답 포함)'를 만들어줘. 
형식은 반드시 JSON으로 반환해:
{
  "summary": ["요약1", "요약2", "요약3"],
  "quiz": [
    {"q": "질문1", "a": "정답1"},
    {"q": "질문2", "a": "정답2"},
    {"q": "질문3", "a": "정답3"}
  ]
}
내용: ${content}`;
            let text = "";
            if (!state.apiKey) {
                // Keyless Fallback Mock Data
                text = JSON.stringify({
                    summary: ["(API 키 없이 작성된 요약입니다)", "첫 번째 문장: " + content.substring(0, 20) + "...", "꾸준한 학습이 중요합니다."],
                    quiz: [
                        { q: "위 내용의 핵심 키워드는 무엇일까요?", a: "(직접 생각해보기)" },
                        { q: "가장 중요하다고 생각되는 부분은?", a: "(복습하기)" },
                        { q: "이 내용을 실생활에 어떻게 적용할 수 있을까요?", a: "(응용하기)" }
                    ]
                });
                await new Promise(r => setTimeout(r, 1000)); // Simulate delay
            } else {
                const modelName = await getBestModel(state.apiKey);
                const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${state.apiKey}`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] })
                });
                const data = await response.json();
                if(data.error) throw new Error(data.error.message);
                
                text = data.candidates[0].content.parts[0].text;
            }
            text = text.replace(/```json/g, '').replace(/```/g, '').trim();
            const parsed = JSON.parse(text);
            summaryList = parsed.summary;
            quizzes = parsed.quiz;
        } catch (e) {
            console.error(e);
            alert("API 호출 실패. 키를 확인하세요. 로컬 분석으로 대체합니다.");
            ({summaryList, quizzes} = localPseudoAI(content));
        }
    } else {
        // Pseudo AI
        ({summaryList, quizzes} = localPseudoAI(content));
    }

    document.getElementById('aiLoadingPanel').style.display = 'none';

    const newNote = { id: generateId(), title, content, summaryList, quizzes, date: getTodayDateStr() };
    state.notes.unshift(newNote);
    saveState(state);

    document.getElementById('noteTitle').value = '';
    document.getElementById('noteContent').value = '';
    renderNotes();
});

function localPseudoAI(content) {
    const sentences = content.split(/[.?!]\s/).filter(s => s.trim().length > 0);
    const summaryList = sentences.slice(0, 3).map(s => s + ".");
    const words = content.split(' ').filter(w => w.length > 2);
    const quizzes = [
        { q: `문서의 핵심 단어 중 하나는 무엇일까요?`, a: words[0] || "없음" },
        { q: `이 문서의 주제는 무엇과 관련이 깊을까요?`, a: words[Math.floor(words.length/2)] || "없음" },
        { q: `이 내용을 한 단어로 요약하면?`, a: words[words.length-1] || "없음" }
    ];
    return { summaryList, quizzes };
}

function loadNote(id) {
    const note = getState().notes.find(n => n.id === id);
    if (!note) return;
    
    document.getElementById('noteTitle').value = note.title;
    document.getElementById('noteContent').value = note.content;
    
    document.getElementById('aiSummaryList').innerHTML = note.summaryList.map(s => `<li>${s}</li>`).join('');
    document.getElementById('aiQuizList').innerHTML = note.quizzes.map((q, i) => `
        <div class="ai-quiz-card">
            <strong>Q${i+1}. ${q.q}</strong><br>
            <span style="color:var(--accent-green); cursor:pointer;" onclick="this.textContent='정답: ${q.a}'">👉 클릭하여 정답 보기</span>
        </div>
    `).join('');
}

window.deleteNote = (id) => {
    const state = getState();
    state.notes = state.notes.filter(n => n.id !== id);
    saveState(state);
    
    document.getElementById('noteTitle').value = '';
    document.getElementById('noteContent').value = '';
    document.getElementById('aiSummaryList').innerHTML = '';
    document.getElementById('aiQuizList').innerHTML = '';
    
    renderNotes();
};

function renderNotes() {
    const state = getState();
    const list = document.getElementById('savedNotesList');
    list.innerHTML = '';
    
    if (state.notes.length === 0) return;
    
    const latest = state.notes[0];
    // By default, load the latest note's summary if the fields are empty
    if (!document.getElementById('noteTitle').value && !document.getElementById('noteContent').value) {
        document.getElementById('aiSummaryList').innerHTML = latest.summaryList.map(s => `<li>${s}</li>`).join('');
        document.getElementById('aiQuizList').innerHTML = latest.quizzes.map((q, i) => `
            <div class="ai-quiz-card">
                <strong>Q${i+1}. ${q.q}</strong><br>
                <span style="color:var(--accent-green); cursor:pointer;" onclick="this.textContent='정답: ${q.a}'">👉 클릭하여 정답 보기</span>
            </div>
        `).join('');
    }

    state.notes.forEach(note => {
        list.innerHTML += `
            <li class="saved-note-item glass-panel" style="position:relative;" onclick="loadNote('${note.id}')">
                <strong>${note.title}</strong>
                <div style="font-size:12px; color:var(--text-muted)">${note.date}</div>
                <button class="delete-btn" style="position:absolute; top:8px; right:8px;" onclick="event.stopPropagation(); deleteNote('${note.id}')">
                    <i class="fa-solid fa-trash"></i>
                </button>
            </li>
        `;
    });
}


// --- 6. Flashcards ---
document.getElementById('addCardBtn').addEventListener('click', () => {
    const front = document.getElementById('fcFront').value.trim();
    const back = document.getElementById('fcBack').value.trim();
    if(!front || !back) return;
    const state = getState();
    state.flashcards.push({ id: generateId(), front, back });
    saveState(state);
    document.getElementById('fcFront').value = '';
    document.getElementById('fcBack').value = '';
    renderFlashcards();
});
document.getElementById('toggleAllCardsBtn').addEventListener('click', () => {
    document.querySelectorAll('.fc-card-wrapper').forEach(c => c.classList.toggle('flipped'));
});
function renderFlashcards() {
    const grid = document.getElementById('flashcardGrid');
    grid.innerHTML = '';
    getState().flashcards.forEach(c => {
        grid.innerHTML += `
            <div class="fc-card-wrapper" onclick="this.classList.toggle('flipped')">
                <div class="fc-inner">
                    <div class="fc-front"><h3>${c.front}</h3><button class="fc-del" onclick="event.stopPropagation(); deleteCard('${c.id}')"><i class="fa-solid fa-trash"></i></button></div>
                    <div class="fc-back">
                        <p>${c.back}</p>
                        <button class="fc-copy" onclick="event.stopPropagation(); copyText('${c.back}')">복사하기</button>
                    </div>
                </div>
            </div>`;
    });
}
window.deleteCard = (id) => { const s = getState(); s.flashcards = s.flashcards.filter(x=>x.id!==id); saveState(s); renderFlashcards(); }
window.copyText = (txt) => { navigator.clipboard.writeText(txt); alert('복사되었습니다.'); }


// --- 7. Milestones ---
document.getElementById('addMilestoneGoalBtn').addEventListener('click', () => {
    const title = document.getElementById('msGoalTitle').value.trim();
    const date = document.getElementById('msGoalDate').value;
    if(!title) return;
    const state = getState();
    state.milestones.push({ id: generateId(), title, date, subtasks: [] });
    saveState(state);
    document.getElementById('msGoalTitle').value = '';
    renderMilestones();
});
window.addMilestoneSub = (mId) => {
    const input = document.getElementById(`msSubInput-${mId}`);
    if(!input.value.trim()) return;
    const state = getState();
    const m = state.milestones.find(x => x.id === mId);
    m.subtasks.push({ id: generateId(), title: input.value.trim(), done: false });
    saveState(state);
    renderMilestones();
};
window.addQuickMilestone = () => {
    const input = document.getElementById('dashMsQuickInput');
    if(!input || !input.value.trim()) return;
    const state = getState();
    state.milestones.push({ id: generateId(), title: input.value.trim(), date: '', subtasks: [] });
    saveState(state);
    input.value = '';
    renderMilestones();
};
window.toggleMsSub = (mId, sId) => {
    const state = getState();
    const s = state.milestones.find(x => x.id === mId).subtasks.find(x => x.id === sId);
    s.done = !s.done;
    saveState(state);
    renderMilestones();
};
window.deleteMilestone = (mId) => { const s = getState(); s.milestones = s.milestones.filter(x=>x.id!==mId); saveState(s); renderMilestones(); };
function renderMilestones() {
    const list = document.getElementById('milestonesList');
    list.innerHTML = '';
    getState().milestones.forEach(m => {
        const doneCount = m.subtasks.filter(x => x.done).length;
        const total = m.subtasks.length;
        const p = total === 0 ? 0 : Math.round((doneCount / total) * 100);
        
        let subHtml = m.subtasks.map(s => `
            <li class="subtask-item">
                <input type="checkbox" ${s.done ? 'checked' : ''} onchange="toggleMsSub('${m.id}', '${s.id}')">
                <span style="${s.done ? 'text-decoration:line-through; opacity:0.5;' : ''}">${s.title}</span>
            </li>
        `).join('');

        list.innerHTML += `
            <div class="ms-item">
                <div class="ms-header">
                    <div>
                        <div class="ms-title">${m.title}</div>
                        <div style="font-size:12px; color:var(--text-muted); margin-top:4px;">${m.date ? `목표일: ${m.date}` : '기한 없음'}</div>
                    </div>
                    <button class="delete-btn" onclick="deleteMilestone('${m.id}')"><i class="fa-solid fa-trash"></i></button>
                </div>
                <div class="ms-progress-bar"><div class="ms-progress-fill" style="width:${p}%"></div></div>
                <ul class="subtask-list">${subHtml}</ul>
                <div style="display:flex; gap:8px; margin-top:12px;">
                    <input type="text" id="msSubInput-${m.id}" placeholder="세부 목표 추가..." style="flex:1; padding:6px 10px; font-size:12px;">
                    <button class="primary-btn" style="padding:6px 12px; font-size:12px;" onclick="addMilestoneSub('${m.id}')">추가</button>
                    <button id="msRecommendBtn-${m.id}" style="padding:6px 12px; font-size:12px; background:var(--accent-purple); color:white; border:none; border-radius:8px; cursor:pointer;" onclick="recommendMilestoneSub('${m.id}')"><i class="fa-solid fa-wand-magic-sparkles"></i> AI 추천</button>
                </div>
            </div>`;
    });
}

window.recommendMilestoneSub = async (mId) => {
    const state = getState();
    const m = state.milestones.find(x => x.id === mId);
    
    const btn = document.getElementById(`msRecommendBtn-${mId}`);
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> 분석 중...';
    btn.disabled = true;
    
    try {
        let tasks = [];
        if (!state.apiKey) {
            // Keyless Fallback Mock Data
            tasks = [
                `"${m.title}" 관련 기초 개념 학습하기`,
                "매일 30분씩 꾸준히 연습/투자하기",
                "관련 정보나 꿀팁을 커뮤니티에서 검색하기"
            ];
            await new Promise(r => setTimeout(r, 800)); // Simulate delay
        } else {
            const prompt = `내 목표는 "${m.title}" 이야. 이 목표를 달성하기 위해 당장 실천할 수 있는 구체적인 세부 행동(Subtask) 3가지만 추천해줘. 반드시 JSON 배열 문자열만 출력해. 예시: ["행동1", "행동2", "행동3"]`;
            const modelName = await getBestModel(state.apiKey);
            const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${state.apiKey}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] })
            });
            const data = await response.json();
            if(data.error) throw new Error(data.error.message);
            
            let text = data.candidates[0].content.parts[0].text;
            text = text.replace(/```json/g, '').replace(/```/g, '').trim();
            tasks = JSON.parse(text);
        }
        
        tasks.forEach(t => m.subtasks.push({ id: generateId(), title: t, done: false }));
        saveState(state);
        renderMilestones();
    } catch (e) {
        console.error(e);
        alert("추천 실패: " + (e.message || "API 호출 에러"));
        btn.innerHTML = '<i class="fa-solid fa-wand-magic-sparkles"></i> AI 추천';
        btn.disabled = false;
    }
};

// --- 8. Mini Tools ---
document.getElementById('textCounterInput').addEventListener('input', (e) => {
    document.getElementById('charCount').textContent = e.target.value.length;
    document.getElementById('charCountNoSpace').textContent = e.target.value.replace(/\s/g, '').length;
});
document.getElementById('genNumberBtn').addEventListener('click', () => {
    const min = parseInt(document.getElementById('numGenMin').value);
    const max = parseInt(document.getElementById('numGenMax').value);
    if (min >= max) return alert("최대값이 최소값보다 커야 합니다.");
    const res = document.getElementById('numGenResult');
    res.classList.add('spin');
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const playTick = (freq) => {
        const osc = ctx.createOscillator(); const gain = ctx.createGain();
        osc.connect(gain); gain.connect(ctx.destination);
        osc.type = 'triangle'; osc.frequency.setValueAtTime(freq, ctx.currentTime);
        gain.gain.setValueAtTime(0.1, ctx.currentTime); gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.1);
        osc.start(ctx.currentTime); osc.stop(ctx.currentTime + 0.1);
    };
    let count = 0; const steps = 2000 / 50;
    const interval = setInterval(() => {
        res.textContent = Math.floor(Math.random() * (max - min + 1)) + min;
        if (count % 3 === 0) playTick(600 + (count*10));
        if (++count > steps) { clearInterval(interval); res.classList.remove('spin'); res.textContent = "🎲 " + (Math.floor(Math.random() * (max - min + 1)) + min) + " 🎲"; playTick(1200); }
    }, 50);
});

// Calculator
const calcInput = document.getElementById('calcInput');
document.querySelectorAll('.calc-btn').forEach(b => {
    b.addEventListener('click', (e) => {
        const v = e.target.textContent;
        if(v === 'C') calcInput.value = '';
        else calcInput.value += v;
    });
});
document.getElementById('calcEval').addEventListener('click', () => {
    try {
        const res = new Function('return ' + calcInput.value)();
        document.getElementById('calcResult').textContent = res;
    } catch(e) { document.getElementById('calcResult').textContent = 'Error'; }
});


// --- 9. Community ---
let activeTag = 'all';
document.querySelectorAll('.comm-tag').forEach(t => {
    t.addEventListener('click', (e) => {
        document.querySelectorAll('.comm-tag').forEach(x=>x.classList.remove('active'));
        e.target.classList.add('active');
        activeTag = e.target.getAttribute('data-tag');
        renderPosts();
    });
});
document.getElementById('submitPostBtn').addEventListener('click', () => {
    const title = document.getElementById('newPostTitle').value.trim();
    const content = document.getElementById('newPostContent').value.trim();
    if (!title || !content) return;
    const state = getState();
    state.posts.unshift({ id: generateId(), title, content, tag: document.getElementById('newPostTag').value, date: new Date().toLocaleString(), isMine: true });
    saveState(state);
    document.getElementById('newPostTitle').value = '';
    document.getElementById('newPostContent').value = '';
    renderPosts();
});
document.getElementById('searchPostInput').addEventListener('input', renderPosts);
function renderPosts() {
    const state = getState();
    const feed = document.getElementById('communityFeed');
    feed.innerHTML = '';
    const searchQ = document.getElementById('searchPostInput').value.toLowerCase();
    
    let filtered = state.posts;
    if (activeTag !== 'all') filtered = filtered.filter(p => p.tag === activeTag);
    if (searchQ) filtered = filtered.filter(p => p.title.toLowerCase().includes(searchQ) || p.content.toLowerCase().includes(searchQ));
    
    filtered.forEach(post => {
        feed.innerHTML += `
            <div class="post-card glass-panel">
                <div class="post-header">
                    <div class="post-title"><span style="color:var(--accent); font-size:14px; margin-right:8px;">#${post.tag}</span>${post.title} ${post.isMine ? '<span class="my-badge">내 글</span>' : ''}</div>
                    <div class="post-meta">${post.date}</div>
                </div>
                <div class="post-content">${post.content}</div>
                ${post.isMine ? `<button class="delete-btn" style="position:absolute; top:24px; right:24px;" onclick="deletePost('${post.id}')"><i class="fa-solid fa-trash"></i></button>` : ''}
            </div>
        `;
    });
}
window.deletePost = (id) => { const s = getState(); s.posts = s.posts.filter(p => p.id !== id); saveState(s); renderPosts(); };

// --- 10. Feedback ---
document.getElementById('submitFeedbackBtn').addEventListener('click', () => {
    const txt = document.getElementById('feedbackText').value.trim();
    if(!txt) return;
    alert("소중한 의견 감사합니다! (현재 로컬에만 보관됩니다)");
    document.getElementById('feedbackText').value = '';
});

// --- Init ---
renderDashboardLayout();
renderFlashcards();
renderMilestones();
renderPosts();
renderNotes();

// --- 11. Translator (V3) ---
document.getElementById('transBtn').addEventListener('click', async () => {
    const sourceText = document.getElementById('transSource').value.trim();
    if (!sourceText) return;
    
    const state = getState();
    const resBox = document.getElementById('transResult');
    resBox.value = "번역 중입니다...";
    
    try {
        if (!state.apiKey) {
            // Free public proxy for translation if no key is provided
            const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=ko&tl=en&dt=t&q=${encodeURIComponent(sourceText)}`;
            const response = await fetch(url);
            const data = await response.json();
            resBox.value = data[0].map(x => x[0]).join('');
            return;
        }
        
        const prompt = `다음 텍스트를 가장 자연스럽고 매끄러운 영어로 번역해줘. 번역된 결과만 텍스트로 출력해줘:\n\n${sourceText}`;
        const modelName = await getBestModel(state.apiKey);
        const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${state.apiKey}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] })
        });
        const data = await response.json();
        
        if(data.error) {
            console.warn("Gemini API Error, falling back to free proxy:", data.error.message);
            const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=ko&tl=en&dt=t&q=${encodeURIComponent(sourceText)}`;
            const fallbackRes = await fetch(url);
            const fallbackData = await fallbackRes.json();
            resBox.value = fallbackData[0].map(x => x[0]).join('');
            return;
        }
        
        resBox.value = data.candidates[0].content.parts[0].text.trim();
    } catch (e) {
        console.error("Fetch failed, falling back to free proxy:", e);
        try {
            const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=ko&tl=en&dt=t&q=${encodeURIComponent(sourceText)}`;
            const fallbackRes = await fetch(url);
            const fallbackData = await fallbackRes.json();
            resBox.value = fallbackData[0].map(x => x[0]).join('');
        } catch(err) {
            resBox.value = "번역기 호출에 완전히 실패했습니다. 인터넷 연결을 확인해주세요.";
        }
    }
});

// --- 12. Image Studio (V3 & V4) ---
const imgCanvas = document.getElementById('imgCanvas');
const ctx = imgCanvas.getContext('2d');
let currentImage = null;
let imageHistory = [];

function renderImageHistory() {
    const strip = document.getElementById('imgHistoryStrip');
    if(imageHistory.length === 0) {
        strip.innerHTML = '<div style="font-size:12px; color:rgba(255,255,255,0.3);">아직 저장된 이미지가 없습니다.</div>';
        return;
    }
    strip.innerHTML = '';
    imageHistory.forEach((dataUrl) => {
        const img = document.createElement('img');
        img.src = dataUrl;
        img.style = 'height: 60px; width: 60px; object-fit: cover; border-radius: 4px; cursor: pointer; border: 1px solid var(--glass-border); flex-shrink: 0;';
        img.onclick = () => loadHistoryImage(dataUrl);
        strip.appendChild(img);
    });
}

function addToHistory(dataUrl) {
    if(!imageHistory.includes(dataUrl)) {
        imageHistory.push(dataUrl);
        if(imageHistory.length > 8) imageHistory.shift();
    }
    renderImageHistory();
}

function loadHistoryImage(dataUrl) {
    const img = new Image();
    img.onload = () => {
        currentImage = img;
        imgCanvas.width = img.width;
        imgCanvas.height = img.height;
        ctx.drawImage(img, 0, 0);
        document.getElementById('imgUploadPrompt').style.display = 'none';
        imgCanvas.style.display = 'block';
        document.getElementById('imgWidth').value = img.width;
        document.getElementById('imgHeight').value = img.height;
    };
    img.src = dataUrl;
}

document.getElementById('btnImgUpload').addEventListener('click', () => document.getElementById('imgUploadInput').click());
document.getElementById('imgUploadPrompt').addEventListener('click', () => document.getElementById('imgUploadInput').click());

document.getElementById('imgUploadInput').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    
    const reader = new FileReader();
    reader.onload = (event) => {
        const img = new Image();
        img.onload = () => {
            currentImage = img;
            imgCanvas.width = img.width;
            imgCanvas.height = img.height;
            ctx.drawImage(img, 0, 0);
            
            document.getElementById('imgUploadPrompt').style.display = 'none';
            imgCanvas.style.display = 'block';
            
            document.getElementById('imgWidth').value = img.width;
            document.getElementById('imgHeight').value = img.height;
            addToHistory(imgCanvas.toDataURL());
        };
        img.src = event.target.result;
    };
    reader.readAsDataURL(file);
});

document.getElementById('btnImgResize').addEventListener('click', () => {
    if (!currentImage) return alert("이미지를 먼저 업로드하세요.");
    const w = parseInt(document.getElementById('imgWidth').value);
    const h = parseInt(document.getElementById('imgHeight').value);
    if (!w || !h) return alert("유효한 해상도를 입력하세요.");
    
    // Create a temporary canvas to resize smoothly
    const tempCanvas = document.createElement('canvas');
    tempCanvas.width = w;
    tempCanvas.height = h;
    const tCtx = tempCanvas.getContext('2d');
    tCtx.drawImage(currentImage, 0, 0, w, h);
    
    // Update main canvas
    imgCanvas.width = w;
    imgCanvas.height = h;
    ctx.drawImage(tempCanvas, 0, 0);
    
    // Update current image source so subsequent crops/resizes work on the new state
    const newImg = new Image();
    newImg.onload = () => { 
        currentImage = newImg; 
        addToHistory(imgCanvas.toDataURL());
    };
    newImg.src = imgCanvas.toDataURL();
});

document.getElementById('btnImgAICorrect').addEventListener('click', () => {
    if (!currentImage) return alert("이미지를 먼저 업로드하세요.");
    // Simulate AI Correction using HTML5 Canvas Filters
    ctx.filter = 'contrast(1.2) saturate(1.3) brightness(1.1)';
    ctx.drawImage(currentImage, 0, 0, imgCanvas.width, imgCanvas.height);
    ctx.filter = 'none'; // reset filter
    alert("AI 자동 보정(대비/채도/밝기 최적화)이 적용되었습니다.");
    
    const newImg = new Image();
    newImg.onload = () => { 
        currentImage = newImg; 
        addToHistory(imgCanvas.toDataURL());
    };
    newImg.src = imgCanvas.toDataURL();
});

document.getElementById('btnImgCrop').addEventListener('click', () => {
    if (!currentImage) return alert("이미지를 먼저 업로드하세요.");
    
    const size = Math.min(imgCanvas.width, imgCanvas.height);
    const startX = (imgCanvas.width - size) / 2;
    const startY = (imgCanvas.height - size) / 2;
    
    const tempCanvas = document.createElement('canvas');
    tempCanvas.width = size;
    tempCanvas.height = size;
    const tCtx = tempCanvas.getContext('2d');
    tCtx.drawImage(imgCanvas, startX, startY, size, size, 0, 0, size, size);
    
    imgCanvas.width = size;
    imgCanvas.height = size;
    ctx.drawImage(tempCanvas, 0, 0);
    document.getElementById('imgWidth').value = size;
    document.getElementById('imgHeight').value = size;
    
    const newImg = new Image();
    newImg.onload = () => { 
        currentImage = newImg; 
        addToHistory(imgCanvas.toDataURL());
    };
    newImg.src = imgCanvas.toDataURL();
});

document.getElementById('btnImgDownload').addEventListener('click', () => {
    if (!currentImage) return alert("이미지가 없습니다.");
    const link = document.createElement('a');
    link.download = 'zenith_edited_image.png';
    link.href = imgCanvas.toDataURL();
    link.click();
});

// --- Timer Reset Check on Load ---
function checkTimerReset() {
    const state = getState();
    const today = getTodayDateStr();
    if (state.lastStudyDate && state.lastStudyDate !== today) {
        state.yesterdayStudyTime = state.studyTime || 0;
        state.studyTime = 0;
        state.lastStudyDate = today;
        saveState(state);
    } else if (!state.lastStudyDate) {
        state.lastStudyDate = today;
        saveState(state);
    }
}
checkTimerReset();
updateDashboardStats(); // run once to render yesterday time
