// ==UserScript==
// @name         AtCoderProblemCopier
// @name:en      AtCoderProblemCopier
// @name:zh-CN   AtCoderProblemCopier
// @name:zh-TW   AtCoderProblemCopier
// @namespace    https://github.com/HHayasaka25/AtCoder-Problem-Copier
// @version      1.0.1
// @description  AtCoderの問題文と解説に、Markdown形式でコピーするボタンを追加します。
// @description:en Add buttons to copy AtCoder problem statements and editorials in Markdown format
// @description:zh-CN 在AtCoder题目和题解页面添加Markdown格式的复制按钮
// @description:zh-TW 在AtCoder題目和題解頁面添加Markdown格式的複製按鈕
// @author       LIama
// @license      MIT
// @homepage     https://github.com/HHayasaka25/AtCoder-Problem-Copier
// @supportURL   https://github.com/HHayasaka25/AtCoder-Problem-Copier/issues
// @match        https://atcoder.jp/contests/*/tasks/*
// @match        https://atcoder.jp/contests/*/editorial/*
// @grant        GM_registerMenuCommand
// @run-at       document-end
// @downloadURL https://update.greasyfork.org/scripts/565854/AtCoderProblemCopier.user.js
// @updateURL https://update.greasyfork.org/scripts/565854/AtCoderProblemCopier.meta.js
// ==/UserScript==

(function () {
	'use strict';

	// ---------------------------------------------------------------
	// 設定
	// ---------------------------------------------------------------

	const STORAGE_KEY = "AtCoderProblemCopier.settings";

	// コピーする項目（この順番で設定画面に並ぶ）
	const ITEMS = [
		{ key: "url", default: true, ja: "URL", en: "URL" },
		{ key: "title", default: false, ja: "問題名", en: "Problem title" },
		{ key: "limit", default: true, ja: "実行時間制限・メモリ制限", en: "Time / memory limit" },
		{ key: "statement", default: true, ja: "問題文", en: "Problem Statement" },
		{ key: "constraints", default: true, ja: "制約", en: "Constraints" },
		{ key: "input", default: true, ja: "入力", en: "Input" },
		{ key: "output", default: true, ja: "出力", en: "Output" },
		{ key: "samples", default: true, ja: "入力例・出力例", en: "Sample Input / Output" },
		{ key: "others", default: true, ja: "上記以外の見出し（部分点など）", en: "Other sections (partial scores, etc.)" },
	];

	// コードブロック内の数式を囲む記号
	const CODE_MATH_OPTIONS = [
		{ value: "$$", ja: "$$ で囲む（例: $$A_1$$）", en: "Wrap in $$ (e.g. $$A_1$$)" },
		{ value: "$", ja: "$ で囲む（例: $A_1$）", en: "Wrap in $ (e.g. $A_1$)" },
		{ value: "", ja: "囲まない（例: A_1）", en: "Do not wrap (e.g. A_1)" },
	];

	// 設定画面の文言
	const TEXT = {
		ja: {
			dialogTitle: "AtCoderProblemCopier の設定", items: "コピーする項目", codeMath: "コードブロック内の数式",
			note: "変更はすぐに保存されます。解説ページでは、コピーする項目のうち「URL」と「問題名」だけが反映されます。", reset: "初期設定に戻す", close: "閉じる",
		},
		en: {
			dialogTitle: "AtCoderProblemCopier Settings", items: "What to copy", codeMath: "Math in code blocks",
			note: "Changes are saved immediately. On editorial pages, only \"URL\" and \"Problem title\" apply.", reset: "Reset to defaults", close: "Close",
		},
	};

	// localStorageに書き込めない環境では、ページを開いている間だけ設定を保持する
	let unsavedSettings = null;

	function defaultSettings() {
		const items = {};
		ITEMS.forEach(item => { items[item.key] = item.default; });
		return { items, codeMath: "$$" };
	}

	function loadSettings() {
		if (unsavedSettings) return unsavedSettings;
		const settings = defaultSettings();
		let saved = null;
		try {
			saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
		} catch (err) {
			console.warn("[APC] 設定を読み込めないため、初期設定を使います:", err);
		}
		if (!saved || typeof saved !== "object") return settings;

		// 保存されている値のうち、正しいものだけを反映する
		ITEMS.forEach(({ key }) => {
			if (saved.items && typeof saved.items[key] === "boolean") settings.items[key] = saved.items[key];
		});
		if (CODE_MATH_OPTIONS.some(o => o.value === saved.codeMath)) settings.codeMath = saved.codeMath;
		return settings;
	}

	function saveSettings(settings) {
		try {
			localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
			unsavedSettings = null;
		} catch (err) {
			console.warn("[APC] 設定を保存できませんでした:", err);
			unsavedSettings = settings;
		}
	}

	// ---------------------------------------------------------------
	// 起動
	// ---------------------------------------------------------------

	function main() {
		initButtons();
		watchLanguageSwitch();
		// 設定画面は拡張機能（Tampermonkeyなど）のメニューから開く
		if (typeof GM_registerMenuCommand === "function") {
			GM_registerMenuCommand("設定 / Settings", () => openSettings(getDisplayedLang()));
		}
	}

	// 現在表示されている問題文の言語
	function getDisplayedLang() {
		const isVisible = node => node && getComputedStyle(node).display !== "none";
		const ja = document.querySelector("#task-statement .lang-ja");
		const en = document.querySelector("#task-statement .lang-en");
		if (!ja && !en) {
			// 解説ページなど、問題文がない場合はページの表示言語に合わせる
			const meta = document.querySelector('meta[http-equiv="Content-Language"]');
			return meta && meta.content === "en" ? "en" : "ja";
		}
		return isVisible(en) && !isVisible(ja) ? "en" : "ja";
	}

	// ---------------------------------------------------------------
	// ボタン
	// ---------------------------------------------------------------

	function initButtons() {
		// 既存のボタンを削除（重複防止）
		document.querySelectorAll(".ext-copy-group").forEach(el => el.remove());

		if (/\/editorial\/\d+\/?$/.test(location.pathname)) {
			initEditorialButton();
			return;
		}

		const taskStatement = document.querySelector("#task-statement");
		if (!taskStatement) return;

		// 指定された範囲で、特定のテキストを含むh3を探す。なければ最初のh3を返す
		const findHeader = (root, candidates) => {
			const headers = Array.from(root.querySelectorAll("h3"));
			for (const text of candidates) {
				const found = headers.find(h => h.textContent.includes(text));
				if (found) return found;
			}
			return headers[0] || null;
		};

		// 日本語と英語のそれぞれの範囲にボタンを置く。非表示の言語のボタンは範囲ごと隠れるので、
		// 見えているボタンを押すと、必ず現在表示している言語がコピーされる
		const jaNode = taskStatement.querySelector(".lang-ja");
		const enNode = taskStatement.querySelector(".lang-en");
		const areas = [];
		if (jaNode) areas.push({ root: jaNode, lang: "ja", candidates: ["問題文"] });
		if (enNode) areas.push({ root: enNode, lang: "en", candidates: ["Problem Statement"] });
		if (areas.length === 0) {
			// 言語タグがない場合は全体を日本語として扱う
			areas.push({ root: taskStatement, lang: "ja", candidates: ["問題文", "Problem Statement"] });
		}

		areas.forEach(({ root, lang, candidates }) => {
			const target = findHeader(root, candidates);
			if (target) {
				const hasText = root.querySelector(".part") !== null;
				target.appendChild(createButtonGroup(hasText, () => buildCopyText(root, loadSettings())));
			} else {
				console.log("[APC] ボタン配置先のヘッダーが見つかりませんでした:", lang);
			}
		});
	}

	// 解説ページでは、見出しの「印刷ページ」の右にボタンを置く
	function initEditorialButton() {
		const heading = document.querySelector("#main-container h2");
		if (!heading) {
			console.log("[APC] 解説の見出しが見つかりませんでした。");
			return;
		}
		const hasText = getEditorialNodes(heading).length > 0;
		heading.appendChild(createButtonGroup(hasText, () => buildEditorialText(heading, loadSettings())));
	}

	function createButtonGroup(hasText, getText) {
		const group = document.createElement("span");
		group.className = "ext-copy-group";
		group.style.marginLeft = "10px";
		group.appendChild(makeCopyButton(hasText, getText));
		return group;
	}

	function makeButton(label) {
		const btn = document.createElement("button");
		btn.type = "button";
		btn.className = "btn btn-default btn-sm";
		btn.textContent = label;
		return btn;
	}

	function makeCopyButton(hasText, getText) {
		const btn = makeButton("Copy");

		if (!hasText) {
			btn.disabled = true;
			btn.title = "No text found";
			return btn;
		}

		let timer = null;
		const showResult = message => {
			btn.textContent = message;
			clearTimeout(timer);
			timer = setTimeout(() => { btn.textContent = "Copy"; }, 1200);
		};

		btn.addEventListener("click", async () => {
			try {
				const text = getText();
				if (text === "") {
					showResult("Nothing to copy");
					return;
				}
				await navigator.clipboard.writeText(text);
				showResult("Copied!");
			} catch (err) {
				console.error("[APC] コピー失敗:", err);
				showResult("Copy failed");
			}
		});
		return btn;
	}

	// 言語切り替えボタンのクリックを監視
	function watchLanguageSwitch() {
		const langBtn = document.querySelector("#task-lang-btn");
		if (!langBtn) return;
		// 少し遅延させてからボタンを追加（DOMの更新を待つ）
		langBtn.addEventListener("click", () => setTimeout(initButtons, 50));
	}

	// ---------------------------------------------------------------
	// 設定画面
	// ---------------------------------------------------------------

	function openSettings(lang) {
		const old = document.querySelector("#apc-settings");
		if (old) old.remove();

		const t = TEXT[lang];
		const settings = loadSettings();

		const dialog = document.createElement("dialog");
		dialog.id = "apc-settings";
		dialog.setAttribute("aria-label", t.dialogTitle);
		dialog.style.cssText = "width:min(480px,92vw);max-height:88vh;overflow:auto;padding:20px;border:1px solid #ccc;border-radius:6px;background:#fff;color:#333;font-size:14px;";

		const title = document.createElement("div");
		title.textContent = t.dialogTitle;
		title.style.cssText = "font-size:18px;font-weight:bold;";
		dialog.appendChild(title);

		const addGroup = label => {
			const group = document.createElement("div");
			group.setAttribute("role", "group");
			group.setAttribute("aria-label", label);
			const heading = document.createElement("div");
			heading.textContent = label;
			heading.style.cssText = "margin:16px 0 4px;font-weight:bold;";
			group.appendChild(heading);
			dialog.appendChild(group);
			return group;
		};

		const addChoice = (group, type, name, label, checked, onChange) => {
			const row = document.createElement("label");
			row.style.cssText = "display:flex;gap:8px;align-items:flex-start;margin:0;padding:3px 0;font-weight:normal;cursor:pointer;";
			const input = document.createElement("input");
			input.type = type;
			input.name = name;
			input.checked = checked;
			input.style.cssText = "margin:3px 0 0;flex:none;";
			input.addEventListener("change", () => {
				onChange(input.checked);
				saveSettings(settings);
			});
			const text = document.createElement("span");
			text.textContent = label;
			row.append(input, text);
			group.appendChild(row);
		};

		const itemGroup = addGroup(t.items);
		ITEMS.forEach(item => {
			addChoice(itemGroup, "checkbox", `apc-item-${item.key}`, item[lang], settings.items[item.key],
				checked => { settings.items[item.key] = checked; });
		});

		const mathGroup = addGroup(t.codeMath);
		CODE_MATH_OPTIONS.forEach(option => {
			addChoice(mathGroup, "radio", "apc-code-math", option[lang], settings.codeMath === option.value,
				() => { settings.codeMath = option.value; });
		});

		const note = document.createElement("div");
		note.textContent = t.note;
		note.style.cssText = "margin-top:16px;color:#666;font-size:12px;";
		dialog.appendChild(note);

		const footer = document.createElement("div");
		footer.style.cssText = "display:flex;justify-content:space-between;margin-top:8px;";
		const resetBtn = makeButton(t.reset);
		resetBtn.addEventListener("click", () => {
			saveSettings(defaultSettings());
			openSettings(lang);
		});
		const closeBtn = makeButton(t.close);
		closeBtn.addEventListener("click", () => dialog.close());
		footer.append(resetBtn, closeBtn);
		dialog.appendChild(footer);

		// 設定画面の外側をクリックしたら閉じる（Escキーでも閉じる）
		dialog.addEventListener("mousedown", e => {
			if (e.target !== dialog) return;
			const r = dialog.getBoundingClientRect();
			const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
			if (!inside) dialog.close();
		});
		dialog.addEventListener("close", () => dialog.remove());

		document.body.appendChild(dialog);
		dialog.showModal();
	}

	// ---------------------------------------------------------------
	// コピーする文字列の作成
	// ---------------------------------------------------------------

	function buildCopyText(root, settings) {
		const { items, codeMath } = settings;
		const blocks = [];
		if (items.url) blocks.push(`Source: ${window.location.href}`);
		if (items.title) blocks.push(getTitle());
		if (items.limit) blocks.push(getLimit());
		root.querySelectorAll(".part").forEach(part => {
			if (items[classifyPart(part)]) blocks.push(convertToMarkdown(part, codeMath));
		});
		return blocks.filter(block => block !== "").join("\n\n");
	}

	function buildEditorialText(heading, settings) {
		const { items, codeMath } = settings;
		const blocks = [];
		if (items.url) blocks.push(`Source: ${window.location.href}`);
		if (items.title) blocks.push(getEditorialTitle(heading));
		getEditorialNodes(heading).forEach(node => blocks.push(convertToMarkdown(node, codeMath)));
		return blocks.filter(block => block !== "").join("\n\n");
	}

	// 解説の本文（見出しの下の区切り線から、投稿日時の手前まで）
	function getEditorialNodes(heading) {
		const nodes = [];
		let node = heading.nextElementSibling;
		if (node && node.tagName === "HR") node = node.nextElementSibling;
		while (node && !isEditorialFooter(node)) {
			nodes.push(node);
			node = node.nextElementSibling;
		}
		return nodes;
	}

	// 解説の下にある投稿日時と共有ボタン。
	// 解説のHTMLのタグの対応が崩れていると、本文の要素の中に入ることがある
	function isEditorialFooter(node) {
		return node.classList.contains("a2a_kit") ||
			(node.classList.contains("clearfix") && node.querySelector("time.timeago") !== null);
	}

	// 解説の見出し（例: F - Koch Curve 解説）。投稿者名とボタンは含めない
	function getEditorialTitle(heading) {
		const copy = heading.cloneNode(true);
		copy.querySelectorAll(".small, .btn, .ext-copy-group").forEach(el => el.remove());
		const text = copy.textContent.replace(/\s+/g, " ").trim();
		return text ? `# ${text}` : "";
	}

	// 問題名（「解説」ボタンなどの子要素は含めない）
	function getTitle() {
		const node = document.querySelector("#main-container span.h2");
		if (!node) return "";
		const text = Array.from(node.childNodes)
			.filter(child => child.nodeType === Node.TEXT_NODE)
			.map(child => child.textContent)
			.join(" ").replace(/\s+/g, " ").trim();
		return text ? `# ${text}` : "";
	}

	// 実行時間制限・メモリ制限
	function getLimit() {
		const target = document.querySelector("#main-container");
		if (!target) return "";
		// ほかの拡張機能が同じ行に足した表示（Difficultyなど）を含めないよう、制限の部分だけを取り出す
		const match = target.innerText.match(
			/^\s*((?:実行時間制限|Time Limit)\s*[:：][^/\n]*(?:\/\s*(?:メモリ制限|Memory Limit)\s*[:：][^/\n]*)?)/m);
		return match ? match[1].trim() : "";
	}

	// 見出しから、どの項目に当たるかを判定する
	function classifyPart(part) {
		const h3 = part.querySelector("h3");
		const heading = h3 ? convertToMarkdown(h3, "").replace(/^#+\s*/, "").trim() : "";
		if (/^(問題文|問題$|Problem Statement|Problem$|Statement$)/i.test(heading)) return "statement";
		if (/^(制約|Constraints?)/i.test(heading)) return "constraints";
		if (/^(入力例|出力例|入出力例|サンプル|Sample|(Input|Output) Example)/i.test(heading)) return "samples";
		if (/^(入力|入力形式|Input|Input Format)$/i.test(heading)) return "input";
		if (/^(出力|出力形式|Output|Output Format)$/i.test(heading)) return "output";
		return "others";
	}

	// 描画済みの数式からTeXのソースを取り出す
	function getTex(node) {
		const anno = node.querySelector('annotation[encoding="application/x-tex"]');
		return anno ? anno.textContent.trim() : "";
	}

	// AtCoderのページは、描画前の数式を \( と \) で囲む。描画されずに残った場合に備えて外しておく
	function stripTexDelimiters(text) {
		return text.trim().replace(/^\\\(([\s\S]*)\\\)$/, "$1").trim();
	}

	// 上付き・下付き文字（例: 10<sup>18</sup> -> 10^{18}）
	function toScript(tag, text) {
		const t = text.trim();
		if (!t) return "";
		return (tag === "SUP" ? "^" : "_") + (t.length === 1 ? t : `{${t}}`);
	}

	// 前後に改行を入れて、直前の文章とつながらないようにするタグ
	const BLOCK_TAGS = new Set([
		"BODY", "SECTION", "DIV", "ARTICLE", "MAIN", "ASIDE", "HEADER", "FOOTER", "DL", "DT", "DD", "BLOCKQUOTE",
		"DETAILS", "SUMMARY", "H1", "H2", "H3", "H4", "H5", "H6", "P", "UL", "OL", "LI", "PRE", "TABLE", "HR",
	]);

	// コードブロックの中身を、改行と空白を保ったまま取り出す
	function readCodeBlock(pre, codeMath) {
		const wrap = tex => tex ? `${codeMath}${tex}${codeMath}` : "";
		const walk = node => {
			if (node.nodeType === Node.TEXT_NODE) return node.textContent;
			if (node.nodeType !== Node.ELEMENT_NODE) return "";
			if (node.classList.contains("katex-html")) return "";
			if (node.classList.contains("katex-mathml")) return wrap(getTex(node));
			if (node.tagName === "BR") return "\n";
			// 数式がまだ描画されていない場合は、VARの中身がTeXのソース
			const text = Array.from(node.childNodes).map(walk).join("");
			if (node.tagName === "VAR" && !node.querySelector(".katex-mathml")) return wrap(stripTexDelimiters(text));
			if (node.tagName === "SUP" || node.tagName === "SUB") return toScript(node.tagName, text);
			// 行番号付きのソースコードは、1行が1つのLIになっている
			if (node.tagName === "LI") return `${text}\n`;
			return text;
		};
		// 行頭の字下げを残すため、前後の空行だけを除く
		return walk(pre).replace(/\u00a0/g, " ").replace(/^(?:[ \t]*\r?\n)+/, "").trimEnd();
	}

	// HTML -> Markdown
	function convertToMarkdown(element, codeMath) {
		function walk(node) {
			if (node.nodeType === Node.TEXT_NODE) {
				let text = node.textContent;
				text = text.replace(/\s+/g, " ");
				return text;
			}

			if (node.nodeType !== Node.ELEMENT_NODE) return "";

			// 除外対象のクラスや属性をチェック
			if (
				// Copyボタンは無視
				node.classList.contains("ext-copy-group") ||
				node.classList.contains("div-btn-copy") ||
				node.classList.contains("btn-copy") ||
				node.classList.contains("btn") ||
				// 解説の下の投稿日時と共有ボタンは無視
				isEditorialFooter(node) ||
				// 数式展開後の余計な要素は無視
				node.classList.contains("katex-html") ||
				// 色付きのソースコードは、同じ内容のコピー用の要素が直後にあれば、そちらを使う（二重にコピーしない）
				(node.classList.contains("prettyprint") &&
					node.nextElementSibling?.classList.contains("source-code-for-copy"))
			) {
				return "";
			}

			// 数式の処理
			if (node.classList.contains("katex-mathml")) {
				const latex = getTex(node);
				if (!latex) return "";
				// ディスプレイ数式（ブロック数式）の判定
				// 親要素にkatex-displayがある、またはmathタグにdisplay="block"がある場合
				const isDisplay = node.closest(".katex-display") || node.querySelector('math[display="block"]');
				return isDisplay ? `\n$$\n${latex}\n$$\n` : `$${latex}$`;
			}

			const tag = node.tagName;
			if (tag === "SCRIPT" || tag === "STYLE") return "";
			if (tag === "TABLE") return convertTable(node);
			if (tag === "HR") return "---\n\n";
			if (tag === "CODE" && !node.querySelector("var, .katex")) {
				const code = node.textContent.trim();
				return code ? `\`${code}\`` : "";
			}

			if (tag === "PRE") {
				return `\`\`\`\n${readCodeBlock(node, codeMath)}\n\`\`\`\n\n`;
			}

			// 空白のみのテキストを無視するタグ
			const isBlockContainer = BLOCK_TAGS.has(tag) && tag !== "P" && tag !== "LI" && !/^H\d$/.test(tag);

			let children = "";
			node.childNodes.forEach(child => {
				// コンテナ直下の空白のみのテキストノードは、レイアウト用の改行/インデントとみなして無視する
				if (isBlockContainer && child.nodeType === Node.TEXT_NODE && child.textContent.trim() === "") {
					return;
				}
				let text = walk(child);
				if (text === "") return;
				if (BLOCK_TAGS.has(child.tagName) && children.trim() !== "" && !children.endsWith("\n")) {
					// 箇条書きの中の箇条書きは、空行を挟まずに続ける
					const isNestedList = tag === "LI" && (child.tagName === "UL" || child.tagName === "OL");
					children = children.trimEnd() + (isNestedList ? "\n" : "\n\n");
				}
				// 改行の前後に残る余分な空白を除く
				if (text.startsWith("\n")) children = children.replace(/ +$/, "");
				if (children.endsWith("\n") && child.nodeType === Node.TEXT_NODE) text = text.trimStart();
				// 区切り線が続くときは1本にまとめる
				if (/(^|\n)---\n\n$/.test(children) && text.startsWith("---\n\n")) text = text.slice(5);
				children += text;
			});

			const content = children.trim();
			if (/^H\d$/.test(tag)) return content ? `${"#".repeat(Number(tag[1]))} ${content}\n\n` : "";
			switch (tag) {
				case "LI": {
					// 2行目以降を字下げして、箇条書きの中身として扱われるようにする
					const mark = getListMark(node);
					const indent = " ".repeat(mark.length);
					return `${mark}${content.replace(/\n(?=[^\n])/g, `\n${indent}`)}\n`;
				}
				case "DETAILS":
					// 折りたたみは、どこまでが中身か分かるように前後を区切り線で分ける
					return content ? `---\n\n${content}\n\n---\n\n` : "";
				case "BLOCKQUOTE":
					return content ? `${content.split("\n").map(line => `> ${line}`.trimEnd()).join("\n")}\n\n` : "";
				case "BR": return "\n";
				case "SUP":
				case "SUB":
					return toScript(tag, children);
				case "STRONG":
				case "B":
					return content ? `**${content}**` : "";
				case "A":
					return content && node.getAttribute("href") ? `[${content}](${node.href})` : children;
				case "VAR":
					if (!content) return "";
					return content.startsWith("$") ? content : `$${stripTexDelimiters(content)}$`;
			}
			if (BLOCK_TAGS.has(tag)) return content ? `${content}\n\n` : "";
			return children;
		}

		// 箇条書きの行頭の記号（番号付きの場合は番号）
		function getListMark(li) {
			const list = li.parentElement;
			if (!list || list.tagName !== "OL") return "- ";
			const items = Array.from(list.children).filter(child => child.tagName === "LI");
			return `${list.start + items.indexOf(li)}. `;
		}

		// 表のセルの中にはコードブロックを書けないので、1行ずつ `コード` にして <br> でつなぐ
		function walkInCell(node) {
			if (node.nodeName !== "PRE") return walk(node);
			const hasMath = node.querySelector("var, .katex");
			return readCodeBlock(node, codeMath).split("\n")
				.map(line => line.trim() === "" || hasMath ? line : `\`${line}\``).join("<br>");
		}

		// 表（1行目を見出しの行として扱う）
		function convertTable(table) {
			const rows = Array.from(table.rows).map(row => Array.from(row.cells).map(cell =>
				Array.from(cell.childNodes).map(walkInCell).join("").trim().replace(/\s*\n\s*/g, " ").replace(/\|/g, "\\|")));
			const width = Math.max(0, ...rows.map(row => row.length));
			if (width === 0) return "";
			const lines = rows.map(row => `| ${Array.from({ length: width }, (_, i) => row[i] || "").join(" | ")} |`);
			lines.splice(1, 0, `|${" --- |".repeat(width)}`);
			return `${lines.join("\n")}\n\n`;
		}

		return walk(element).trim();
	}

	main();
})();