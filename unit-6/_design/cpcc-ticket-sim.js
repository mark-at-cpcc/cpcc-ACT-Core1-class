/* ==========================================================================
   CPCC COURSE DESIGN — cpcc-ticket-sim.js          (design change D3, 11/29/2026)
   Companion to cpcc-course-design.css and cpcc-engine.css.
   Plain JavaScript, no libraries.

   The ticket simulator on the Ticket Exercises pages. One ticket has seven
   sections, worked in order:

     1 Scenario                       read
     2 Customer Complaint             read
     3 Customer Information Request   four questions: one opener, three follow-ups
     4 Theories as a Cause            a theory, a test, then the student's decision; three attempts
     5 Solution                       solution (locks), then tools, then parts
     6 Technician Recommendations     one of five, drawn from a pool of ten
     7 Grade and Reset                six marks, shown only when Grade is pressed

   RULES THE SCRIPT ENFORCES
     - Every choice is made in a menu and confirmed with a button. Changing a
       menu never commits anything, so the ticket works with a keyboard and a
       screen reader. A confirmed choice is final.
     - A test result reports what the test found and nothing more. The script
       never says whether a theory is confirmed. The student is asked, and the
       Theory mark judges that decision: Correct only when the student records
       a theory as confirmed on the one result that really confirms the cause.
     - Correct and Incorrect appear only at Grade.
     - A Correct mark shows its explanation. An Incorrect mark shows the one
       word. The cause and the fix are never shown.
     - A Correct interview also says how many key facts the questions brought
       out, and names any question that asked for what the ticket had already
       said (a question marked "known" in the ticket file).
     - Tools and parts are marked against the solution the student locked in,
       right or wrong. After a wrong solution they show the one word, Correct
       or Incorrect, with no reasoning, and the best recommendation is left
       out of the list.
     - Menu order is shuffled on every attempt. The ticket itself never changes.

   MARKUP (written by the renderer from a "::: ticket bank=..." box)
     <section class="cpcc-ticket-sim ticket-card" data-bank="banks/unit1/1.11-A.json"></section>
   For a page that must open from a local file, the ticket can sit inside it:
     <script type="application/json" class="cpcc-ticket-sim-bank"> { ... } <\/script>

   THE TICKET FILE is described in docs/schemas/ticket-sim.schema.json and is
   checked by qa/ticket_check.py.
   ========================================================================== */
(function () {
    'use strict';

    var CPCC = window.CPCC = window.CPCC || {};
    var FORMAT = 'cpcc-ticket-sim-1';
    var MAX_ATTEMPTS = 3;
    var count = 0;

    var STEP_NAMES = {
        scenario: 'Scenario', complaint: 'Customer Complaint', interview: 'Customer Information Request',
        theory: 'Theories as a Cause', solution: 'Solution', recommend: 'Technician Recommendations', grade: 'Grade and Reset'
    };
    /* Section 4: the two answers to "Does this result confirm your theory?" and the line each leaves in the attempt. */
    var DECISION = {
        yes: { menu: 'Yes. This result confirms the theory.', log: 'This result confirms the theory.' },
        no: { menu: 'No. This result does not confirm the theory.', log: 'This result does not confirm the theory.' }
    };
    var NONE = /^none needed$/i;

    /* ------------------------------------------------------------------ helpers */
    function el(tag, cls, text) {
        var e = document.createElement(tag);
        if (cls) e.className = cls;
        if (text !== undefined && text !== null) e.textContent = text;
        return e;
    }
    function add(parent) {
        for (var i = 1; i < arguments.length; i++) if (arguments[i]) parent.appendChild(arguments[i]);
        return parent;
    }
    function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }
    function range(n) { var a = []; for (var i = 0; i < n; i++) a.push(i); return a; }
    function shuffle(a) {
        for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
        return a;
    }
    /* Shuffled order for a list of strings, with "None needed" kept last. */
    function orderNoneLast(list) {
        var rest = [], none = [];
        list.forEach(function (text, i) { (NONE.test(text) ? none : rest).push(i); });
        return shuffle(rest).concat(none);
    }
    function labelled(label, text, cls) {
        var p = el('p', cls || '');
        add(p, el('strong', '', label + ' '));
        p.appendChild(document.createTextNode(text));
        return p;
    }

    /* ------------------------------------------------------------------ loading */
    function fail(box, msg) {
        var warn = el('div', 'callout callout-danger');
        add(warn, el('div', 'callout-title', 'Ticket Not Available'), add(el('div', 'callout-content'), el('p', '', msg)));
        box.appendChild(warn);
    }
    function loadBank(box, done) {
        var inline = box.querySelector('script.cpcc-ticket-sim-bank');
        if (inline) {
            try { done(JSON.parse(inline.textContent)); }
            catch (e) { fail(box, 'The ticket on this page could not be read. ' + e.message); }
            return;
        }
        var src = box.getAttribute('data-bank');
        if (!src) { fail(box, 'No ticket file was given for this ticket.'); return; }
        var xhr = new XMLHttpRequest();
        xhr.open('GET', src, true);
        xhr.onreadystatechange = function () {
            if (xhr.readyState !== 4) return;
            if (xhr.status === 200 || (xhr.status === 0 && xhr.responseText)) {
                try { done(JSON.parse(xhr.responseText)); }
                catch (e) { fail(box, 'The ticket file could not be read. ' + e.message); }
            } else {
                fail(box, 'The ticket file (' + src + ') could not be loaded. If this page was opened from a local file, the browser may block it; use the stand-alone preview build instead.');
            }
        };
        xhr.send();
    }

    /* ------------------------------------------------------------------ one ticket */
    function Sim(box, data) {
        this.box = box;
        this.d = data;
        this.id = 'tsim' + (++count);
        this.attempt = 0;
        this.root = el('div', 'ticket-sim-root');
        box.appendChild(this.root);
        this.start();
    }

    Sim.prototype.start = function () {
        var d = this.d;
        this.attempt++;
        this.s = {
            stream: -1, asked: 0, facts: {}, known: [],
            order: {
                openers: shuffle(range(d.interview.streams.length)), rounds: null,
                theories: shuffle(range(d.theories.length)),
                tests: d.theories.map(function (t) { return shuffle(range(t.tests.length)); }),
                solutions: shuffle(range(d.solutions.length)),
                tools: orderNoneLast(d.tools), parts: orderNoneLast(d.parts)
            },
            attempts: 0, used: {}, picked: -1, pending: null, claimed: null, theoryDone: false,
            solution: -1, tool: -1, part: -1, recList: [], rec: -1, graded: false
        };
        this.build();
    };

    /* The fixed frame of the ticket: band, the seven sections, the controls. */
    Sim.prototype.build = function () {
        var self = this, d = this.d, root = this.root;
        clear(root);
        this.steps = {}; this.slots = {};

        var band = el('div', 'ticket-band');
        var title = el('span', 'ticket-title', d.title);
        title.setAttribute('role', 'heading'); title.setAttribute('aria-level', '2'); title.tabIndex = -1;
        this.title = title;
        add(band, el('span', 'ticket-count', 'Ticket ' + d.id + ' · ' + d.level), title,
            el('span', 'ticket-meta', 'Practice ticket · Draws on ' + d.draws_on));
        root.appendChild(band);
        var body = el('div', 'ticket-body');
        root.appendChild(body);

        function step(key, n) {
            var sec = el('section', 'ticket-sim-step');
            sec.setAttribute('data-sim-step', key);
            var h = el('h3', '', n + '. ' + STEP_NAMES[key]);
            h.id = self.id + '-h-' + key; h.tabIndex = -1;
            sec.setAttribute('aria-labelledby', h.id);
            sec.appendChild(h);
            body.appendChild(sec);
            self.steps[key] = sec;
            return sec;
        }

        /* 1 Scenario */
        var sc = step('scenario', 1), wrap = el('div', 'table-container'), table = el('table'), head = el('thead'), hr = el('tr'),
            th = el('th', '', 'Ticket ' + d.ticket_number), tb = el('tbody');
        th.colSpan = 2;
        add(table, add(head, add(hr, th)), tb);
        d.scenario.forEach(function (row) {
            var tr = el('tr'), k = el('td');
            add(k, el('strong', '', row[0]));
            add(tb, add(tr, k, el('td', '', row[1])));
        });
        add(sc, add(wrap, table));

        /* 2 Customer Complaint */
        var cc = step('complaint', 2), quote = el('blockquote', 'ticket-sim-quote');
        add(quote, el('p', '', '“' + d.complaint + '”'));
        add(cc, quote, el('p', 'ticket-sim-note', d.complaint_via));

        /* 3 Customer Information Request */
        var iv = step('interview', 3);
        add(iv, el('p', '', 'Ask the customer four questions: one to open, then three follow-ups. Choose each question from the menu and press Ask the customer. A question you have asked cannot be taken back. Read the ticket again before you ask. A question it has already answered uses one of your four and tells you nothing new.'));
        this.slots.log = el('div', 'ticket-sim-log');
        this.slots.log.setAttribute('role', 'log');
        this.slots.log.setAttribute('aria-label', 'Your conversation with ' + d.customer_name);
        this.slots.ask = el('div');
        add(iv, this.slots.log, this.slots.ask);

        /* 4 Theories as a Cause */
        var th4 = step('theory', 4);
        add(th4, el('p', '', 'Choose the most likely cause, then choose a test for it. The result reports what the test found. You decide whether it confirms your theory. You have three attempts.'));
        this.slots.attempts = el('div');          /* focus moves to each new attempt, so this is a group, not a live log */
        this.slots.attempts.setAttribute('role', 'group');
        this.slots.attempts.setAttribute('aria-label', 'Your theory attempts');
        this.slots.theory = el('div');
        add(th4, this.slots.attempts, this.slots.theory);

        /* 5 Solution */
        var so = step('solution', 5), warn = el('p');
        add(warn, el('strong', '', 'Choose carefully. Once you lock in a solution, you cannot change it.'));
        add(so, warn);
        this.slots.solution = el('div');
        add(so, this.slots.solution);

        /* 6 Technician Recommendations */
        var re = step('recommend', 6);
        add(re, el('p', '', 'The work is done. Choose the one recommendation you would give the customer and record in the ticket.'));
        this.slots.recommend = el('div');
        add(re, this.slots.recommend);

        /* 7 Grade and Reset */
        var gr = step('grade', 7);
        add(gr, el('p', '', 'Grade shows your six marks. Nothing is marked before you press it. Reset clears the ticket so you can work it again.'));
        var controls = el('div', 'assessment-controls'), g = el('button', 'btn-grade', 'Grade'), r = el('button', 'btn-reset', 'Reset');
        g.type = 'button'; r.type = 'button';
        g.setAttribute('data-sim-action', 'grade'); r.setAttribute('data-sim-action', 'reset');
        g.addEventListener('click', function () { self.grade(); });
        r.addEventListener('click', function () { self.start(); self.title.focus(); });
        this.slots.gradeMsg = el('p', 'ticket-sim-msg');
        this.slots.gradeMsg.setAttribute('role', 'status');
        this.slots.results = el('div', 'ticket-sim-results');
        this.slots.results.tabIndex = -1;
        this.slots.results.setAttribute('data-sim-results', '');
        this.slots.results.hidden = true;
        add(gr, add(controls, g, r), this.slots.gradeMsg, this.slots.results);

        this.lock('theory', 'Opens when the Customer Information Request is finished.');
        this.lock('solution', 'Opens when the Theories as a Cause section is finished.');
        this.lock('recommend', 'Opens when the Solution section is finished.');
        this.renderAsk(false);
    };

    Sim.prototype.heading = function (key) { return this.steps[key].querySelector('h3'); };

    Sim.prototype.lock = function (key, note) {
        var sec = this.steps[key], p = el('p', 'ticket-sim-note ticket-sim-locknote', note);
        sec.classList.add('is-locked');
        Array.prototype.forEach.call(sec.children, function (c) { if (c.tagName !== 'H3') c.hidden = true; });
        sec.appendChild(p);
    };
    Sim.prototype.unlock = function (key) {
        var sec = this.steps[key], note = sec.querySelector('.ticket-sim-locknote');
        if (note) sec.removeChild(note);
        sec.classList.remove('is-locked');
        Array.prototype.forEach.call(sec.children, function (c) { c.hidden = false; });
    };

    /* A menu, its button, and the place for a "choose first" message. */
    Sim.prototype.menu = function (key, labelText, placeholder, items, buttonText, onCommit, preview) {
        var id = this.id + '-' + key, wrap = el('div', 'ticket-sim-form');
        var label = el('label', 'field-label', labelText), sel = el('select', 'field-input'), first = el('option', '', placeholder);
        label.setAttribute('for', id);
        sel.id = id; sel.setAttribute('data-sim', key);
        first.value = '';
        sel.appendChild(first);
        items.forEach(function (it) { var o = el('option', '', it.text); o.value = String(it.value); sel.appendChild(o); });
        var shown = el('p', 'ticket-sim-preview'), btn = el('button', 'quiz-btn', buttonText), msg = el('p', 'ticket-sim-msg');
        shown.hidden = true;
        btn.type = 'button'; btn.setAttribute('data-sim-action', key);
        msg.setAttribute('role', 'status');
        sel.addEventListener('change', function () {
            msg.textContent = '';
            if (!preview) return;
            shown.hidden = !sel.value;
            shown.textContent = sel.value ? 'Selected: ' + sel.options[sel.selectedIndex].textContent : '';
        });
        btn.addEventListener('click', function () {
            if (!sel.value) { msg.textContent = 'Choose from the menu first.'; sel.focus(); return; }
            onCommit(parseInt(sel.value, 10));
        });
        add(wrap, label, sel, preview ? shown : null, btn, msg);
        return { wrap: wrap, select: sel };
    };

    /* ------------------------------------------------------------------ 3 interview */
    Sim.prototype.renderAsk = function (focus) {
        var self = this, s = this.s, d = this.d, slot = this.slots.ask, items, label;
        clear(slot);
        if (s.asked === 4) {
            add(slot, el('p', 'ticket-sim-note', 'Interview finished. You asked four questions.'));
            return;
        }
        if (s.stream < 0) {
            items = s.order.openers.map(function (i) { return { value: i, text: d.interview.streams[i].q }; });
            label = 'Question 1 of 4: your opening question';
        } else {
            var r = s.asked - 1, round = d.interview.streams[s.stream].rounds[r];
            items = s.order.rounds[r].map(function (i) { return { value: i, text: round[i].q }; });
            label = 'Question ' + (s.asked + 1) + ' of 4: your follow-up';
        }
        var m = this.menu('ask', label, 'Choose a question', items, 'Ask the customer', function (v) { self.ask(v); }, true);
        slot.appendChild(m.wrap);
        if (focus) m.select.focus();
    };

    Sim.prototype.ask = function (v) {
        var s = this.s, d = this.d, item;
        if (s.stream < 0) {
            s.stream = v;
            item = d.interview.streams[v];
            s.order.rounds = item.rounds.map(function (round) { return shuffle(range(round.length)); });
        } else {
            item = d.interview.streams[s.stream].rounds[s.asked - 1][v];
        }
        (item.facts || []).forEach(function (f) { s.facts[f] = true; });
        if (item.known === true) s.known.push(item.q);          /* the ticket had already answered this one */
        s.asked++;
        var you = el('p', 'ticket-sim-you'), them = el('p', 'ticket-sim-them');
        add(you, el('span', 'ticket-sim-who', 'You'));
        you.appendChild(document.createTextNode(item.q));
        add(them, el('span', 'ticket-sim-who', d.customer_name));
        them.appendChild(document.createTextNode(item.a));
        add(this.slots.log, you, them);
        if (s.asked === 4) {
            this.renderAsk(false);
            this.unlock('theory');
            this.renderTheory(false);
            this.heading('theory').focus();
        } else {
            this.renderAsk(true);
        }
    };

    /* ------------------------------------------------------------------ 4 theories */
    Sim.prototype.testsLeft = function (t) {
        var used = this.s.used[t] || {};
        return this.s.order.tests[t].filter(function (k) { return !used[k]; });
    };

    Sim.prototype.renderTheory = function (focus) {
        var self = this, s = this.s, d = this.d, slot = this.slots.theory, m;
        clear(slot);
        if (s.theoryDone) {
            var closed = el('p', 'ticket-sim-note', s.claimed
                ? 'You recorded this theory as confirmed on attempt ' + s.claimed.attempt + ' of ' + MAX_ATTEMPTS + '. Continue to the Solution.'
                : 'You have used all ' + MAX_ATTEMPTS + ' attempts without recording a theory as confirmed. Continue to the Solution with what you have learned.');
            closed.tabIndex = -1;           /* focus lands here when the section closes, so the note is read out */
            closed.setAttribute('data-sim-closed', 'theory');
            add(slot, closed);
            return;
        }
        if (s.pending) {
            /* The result is on the page. The student, not the script, says what it shows. */
            add(slot, el('p', '', s.attempts >= MAX_ATTEMPTS
                ? 'This is your last attempt. Either answer closes this section.'
                : 'Yes closes this section with the theory on record. No returns you to the list of theories.'));
            m = this.menu('decide', 'Does this result confirm your theory?', 'Choose your decision',
                [{ value: 1, text: DECISION.yes.menu }, { value: 0, text: DECISION.no.menu }], 'Record my decision',
                function (v) { self.decide(v === 1); }, false);
            slot.appendChild(m.wrap);
            if (focus) m.select.focus();
            return;
        }
        if (s.attempts > 0) {
            add(slot, el('p', 'ticket-sim-note', 'Attempts used: ' + s.attempts + ' of ' + MAX_ATTEMPTS
                + '. Choose another theory, or test the same theory a different way.'));
        }
        if (s.picked < 0) {
            var theories = s.order.theories.filter(function (t) { return self.testsLeft(t).length > 0; })
                .map(function (t) { return { value: t, text: d.theories[t].text }; });
            m = this.menu('theory', 'Attempt ' + (s.attempts + 1) + ' of ' + MAX_ATTEMPTS + ': the most likely cause', 'Choose a theory',
                theories, 'Choose this theory', function (v) { s.picked = v; self.renderTheory(true); }, true);
        } else {
            add(slot, labelled('Theory chosen:', d.theories[s.picked].text, 'ticket-sim-chosen'));
            var tests = this.testsLeft(s.picked).map(function (k) { return { value: k, text: d.theories[s.picked].tests[k].text }; });
            m = this.menu('test', 'How will you test this theory?', 'Choose a test', tests, 'Run this test',
                function (v) { self.runTest(v); }, true);
        }
        slot.appendChild(m.wrap);
        if (focus) m.select.focus();
    };

    /* Running a test uses an attempt and shows what the test found. Nothing here says what the finding means. */
    Sim.prototype.runTest = function (k) {
        var s = this.s, d = this.d, t = s.picked, theory = d.theories[t], test = theory.tests[k];
        s.attempts++;
        (s.used[t] = s.used[t] || {})[k] = true;
        s.picked = -1;
        var entry = el('div', 'ticket-sim-attempt');
        entry.tabIndex = -1;
        add(entry, el('div', 'question-number', 'Attempt ' + s.attempts + ' of ' + MAX_ATTEMPTS),
            labelled('Theory:', theory.text), labelled('Test:', test.text), labelled('Result:', test.result));
        this.slots.attempts.appendChild(entry);
        s.pending = { theory: t, test: k, entry: entry };
        this.renderTheory(false);
        entry.focus();          /* the result is read first; Tab moves on to the decision */
    };

    /* The student's answer to "Does this result confirm your theory?" Yes puts the theory on record and
       closes the section. No sends the student back to the theories, until the attempts run out. */
    Sim.prototype.decide = function (yes) {
        var s = this.s, p = s.pending;
        p.entry.setAttribute('data-sim-decision', yes ? 'yes' : 'no');
        p.entry.appendChild(labelled('Your decision:', yes ? DECISION.yes.log : DECISION.no.log));
        if (yes) s.claimed = { theory: p.theory, test: p.test, attempt: s.attempts };
        s.pending = null;
        s.theoryDone = yes || s.attempts >= MAX_ATTEMPTS;
        if (s.theoryDone) {
            this.renderTheory(false);
            this.unlock('solution');
            this.renderSolution(false);
            this.slots.theory.querySelector('[data-sim-closed]').focus();      /* the closing note is read; Tab moves on to the Solution */
        } else {
            this.renderTheory(true);
        }
    };

    /* The Theory mark. The student must have recorded a theory as confirmed, and the result in front of them
       at that moment must be the one that really confirms the cause. In a checked ticket file only the true
       theory has such a result, and it has exactly one. */
    Sim.prototype.theoryRight = function () {
        var c = this.s.claimed;
        return !!c && this.d.theories[c.theory].tests[c.test].outcome === 'confirmed';
    };

    /* ------------------------------------------------------------------ 5 solution */
    Sim.prototype.renderSolution = function (focus) {
        var self = this, s = this.s, d = this.d, slot = this.slots.solution, m = null;
        clear(slot);
        if (s.solution < 0) {
            m = this.menu('solution', 'Your solution', 'Choose a solution',
                s.order.solutions.map(function (i) { return { value: i, text: d.solutions[i].text }; }), 'Lock in solution',
                function (v) { s.solution = v; s.recList = self.pickRecs(); self.renderSolution(true); }, false);
        } else {
            add(slot, labelled('Solution locked:', d.solutions[s.solution].text, 'ticket-sim-chosen'));
            if (s.tool < 0) {
                m = this.menu('tools', 'Tools this solution requires', 'Choose tools',
                    s.order.tools.map(function (i) { return { value: i, text: d.tools[i] }; }), 'Confirm tools',
                    function (v) { s.tool = v; self.renderSolution(true); }, false);
            } else {
                add(slot, labelled('Tools:', d.tools[s.tool], 'ticket-sim-chosen'));
                if (s.part < 0) {
                    m = this.menu('parts', 'Parts this solution requires', 'Choose parts',
                        s.order.parts.map(function (i) { return { value: i, text: d.parts[i] }; }), 'Confirm parts',
                        function (v) { s.part = v; self.renderSolution(false); self.unlock('recommend'); self.renderRecommend(false); self.heading('recommend').focus(); }, false);
                } else {
                    add(slot, labelled('Parts:', d.parts[s.part], 'ticket-sim-chosen'));
                }
            }
        }
        if (m) { slot.appendChild(m.wrap); if (focus) m.select.focus(); }
    };

    /* Five of the ten. After the right solution: the best one and four that sit near it.
       After a wrong solution: the ones that fit that solution, filled out with other wrong-road
       choices. The best one is never offered after a wrong solution. */
    Sim.prototype.pickRecs = function () {
        var d = this.d, sol = this.s.solution, right = d.solutions[sol].correct === true, fit = [], other = [], best = [];
        d.recommendations.forEach(function (r, i) {
            var fits = r.fits || [];
            if (r.best) { best.push(i); return; }
            if (fits.indexOf(sol) >= 0) fit.push(i);
            else if (fits.some(function (f) { return d.solutions[f].correct !== true; })) other.push(i);
        });
        var list = right ? best.concat(shuffle(fit).slice(0, 4)) : shuffle(fit).concat(shuffle(other)).slice(0, 5);
        return shuffle(list);
    };

    /* ------------------------------------------------------------------ 6 recommendation */
    Sim.prototype.renderRecommend = function (focus) {
        var self = this, s = this.s, d = this.d, slot = this.slots.recommend;
        clear(slot);
        if (s.rec >= 0) {
            add(slot, labelled('Recommendation:', d.recommendations[s.rec].text, 'ticket-sim-chosen'),
                el('p', 'ticket-sim-note', 'Every section is finished. Press Grade to see your marks.'));
            return;
        }
        var set = el('fieldset', 'ticket-sim-radio'), name = this.id + '-rec', firstInput = null;
        add(set, el('legend', 'field-label', 'Your recommendation'));
        s.recList.forEach(function (i) {
            var lab = el('label'), input = el('input');
            input.type = 'radio'; input.name = name; input.value = String(i);
            input.setAttribute('data-sim', 'recommend');
            input.addEventListener('change', function () {
                Array.prototype.forEach.call(set.querySelectorAll('label'), function (l) { l.classList.remove('is-picked'); });
                lab.classList.add('is-picked');
                msg.textContent = '';
            });
            add(lab, input, el('span', '', d.recommendations[i].text));
            set.appendChild(lab);
            if (!firstInput) firstInput = input;
        });
        var btn = el('button', 'quiz-btn', 'Confirm recommendation'), msg = el('p', 'ticket-sim-msg');
        btn.type = 'button'; btn.setAttribute('data-sim-action', 'recommend');
        msg.setAttribute('role', 'status');
        btn.addEventListener('click', function () {
            var picked = set.querySelector('input:checked');
            if (!picked) { msg.textContent = 'Choose a recommendation first.'; if (firstInput) firstInput.focus(); return; }
            s.rec = parseInt(picked.value, 10);
            self.renderRecommend(false);
            self.steps.grade.querySelector('[data-sim-action="grade"]').focus();
        });
        add(slot, set, btn, msg);
        if (focus && firstInput) firstInput.focus();
    };

    /* ------------------------------------------------------------------ 7 grade */
    Sim.prototype.nextOpen = function () {
        var s = this.s;
        if (s.asked < 4) return 'interview';
        if (!s.theoryDone) return 'theory';
        if (s.solution < 0 || s.tool < 0 || s.part < 0) return 'solution';
        if (s.rec < 0) return 'recommend';
        return null;
    };

    Sim.prototype.marks = function () {
        var s = this.s, d = this.d, sol = d.solutions[s.solution], found = Object.keys(s.facts).length;
        return {
            interview: found >= (d.interview.pass || 3),
            theory: this.theoryRight(),
            solution: sol.correct === true,
            tools: s.tool === sol.tool,
            parts: s.part === sol.part,
            recommend: d.recommendations[s.rec].best === true
        };
    };

    Sim.prototype.grade = function () {
        var s = this.s, d = this.d, open = this.nextOpen(), out = this.slots.results;
        if (open) {
            this.slots.gradeMsg.textContent = 'Finish every section before you grade. Next: ' + STEP_NAMES[open] + '.';
            var target = this.steps[open].querySelector('select, input, button');
            if (target) target.focus();
            return;
        }
        this.slots.gradeMsg.textContent = '';
        var m = this.marks(), fb = d.feedback, right = m.solution, total = 0;
        ['interview', 'theory', 'solution', 'tools', 'parts', 'recommend'].forEach(function (k) { if (m[k]) total++; });
        clear(out);
        var h = el('h3', '', 'Your Marks');
        add(out, h, el('p', 'ticket-sim-outcome', right ? 'Ticket resolved.' : 'Ticket not resolved.'),
            el('p', '', right ? "Your solution fixed the customer's problem."
                : "The solution you locked in did not fix the customer's problem. The tools, the parts, and the recommendation that followed it were spent on the wrong repair."),
            labelled(total + ' of 6 marked Correct.', 'Attempt ' + this.attempt + '.'));

        function mark(key, name, ok, text, extra) {
            var box = el('div', 'callout ' + (ok ? 'callout-tip' : 'callout-warning'));
            box.setAttribute('data-sim-result', key);
            box.setAttribute('data-mark', ok ? 'correct' : 'incorrect');
            add(box, el('div', 'callout-title', name + ': ' + (ok ? 'Correct' : 'Incorrect')));
            if (ok && text) {
                var content = el('div', 'callout-content');
                add(content, el('p', '', text));
                if (extra) content.appendChild(extra);
                box.appendChild(content);
            }
            out.appendChild(box);
        }
        /* A Correct interview: the facts the questions brought out, how many of the key facts that is, and any
           question that asked for what the ticket had already said. */
        var facts = null;
        if (m.interview) {
            var list = el('ul'), found = Object.keys(s.facts).length, left = d.facts.length - found;
            Object.keys(s.facts).sort().forEach(function (f) { add(list, el('li', '', d.facts[f])); });
            facts = el('div');
            add(facts, el('p', '', 'What your questions brought out:'), list,
                el('p', '', left <= 0 ? 'You brought out all ' + d.facts.length + ' key facts.'
                    : 'You brought out ' + found + ' of the ' + d.facts.length + ' key facts. ' + (left === 1 ? 'One more was' : left + ' more were')
                        + ' there to be found with a different follow-up question.'));
            if (s.known.length) {
                var again = el('ul');
                s.known.forEach(function (q) { add(again, el('li', '', q)); });
                again.setAttribute('data-sim-known', '');
                add(facts, el('p', '', s.known.length === 1
                    ? 'One of your questions asked for something the ticket had already told you, so it earned nothing new:'
                    : 'These questions asked for something the ticket had already told you, so they earned nothing new:'), again);
            }
        }
        mark('interview', STEP_NAMES.interview, m.interview, fb.interview, facts);
        mark('theory', STEP_NAMES.theory, m.theory, fb.theory);
        mark('solution', 'Solution', m.solution, fb.solution);
        /* After a wrong solution, tools and parts that fit it are still Correct, and the mark is the one word. */
        mark('tools', 'Tools', m.tools, right ? fb.tools : null);
        mark('parts', 'Parts', m.parts, right ? fb.parts : null);
        mark('recommend', STEP_NAMES.recommend, m.recommend, fb.recommendation);
        add(out, el('p', 'ticket-sim-note', 'Press Reset to work this ticket again. The menus are shuffled every time.'));
        out.hidden = false;
        s.graded = true;
        out.focus();
    };

    /* ------------------------------------------------------------------ start-up */
    CPCC.initTicketSims = function (root) {
        var boxes = (root || document).querySelectorAll('.cpcc-ticket-sim');
        Array.prototype.forEach.call(boxes, function (box) {
            if (box.getAttribute('data-sim-ready')) return;
            box.setAttribute('data-sim-ready', '1');
            loadBank(box, function (data) {
                if (!data || data.format !== FORMAT) { fail(box, 'This ticket file is not in the ' + FORMAT + ' format.'); return; }
                box.cpccSim = new Sim(box, data);
            });
        });
    };

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { CPCC.initTicketSims(); });
    else CPCC.initTicketSims();
})();
