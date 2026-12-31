// node tools/check-reads.mjs — 雲端請求只有三種送法，每一個呼叫處用哪一個就是宣告這一筆是什麼：
//   read()（常駐讀取，資料變了畫面自己更新）、once()（只問一次的讀取，要寫原因）、write()（改資料、下指令）。
// 規則全部從程式碼本身看出來，沒有另外維護的清單（唯一寫死的是下面三個傳輸層檔案，少了任何一個就報錯）：
//   1. WebSocketManager.sendMessage 只在傳輸層裡呼叫；別處一律經 hooks/useCallbacks 的 read / once / write，
//      或 hooks/useWebSocket 的 sendOnce / sendWrite（自己對回包的請求層）。
//   2. once / write / sendOnce / sendWrite 只能在發請求的地方直接呼叫，不能改名、當參數轉手（轉手後呼叫處看不出是哪一種）；
//      放進物件只有一種情況可以：當場寫在 createEventRecordingRequests({ once: sendOnce, write: sendWrite }, …) 的第一個參數裡，鍵名是同一個字。
//      只把參數原樣交下去的函式算同一種送法，但不能 export（別的檔案呼叫它時看不出是哪一種）。
//   3. once 的呼叫處，同一行或緊挨著的上一行註解要寫「只問一次：原因」；等雲端接上 live() 就該改成 read 的寫「只問一次（Live: todo）：原因」。
//   4. write 送的 op 名字是讀取（get / list / query / search / fetch 開頭，或 Get / List 結尾）就報錯。op 是常數的成員（OPS.GET_FOO）
//      就查到常數的值（本檔案的，或 import 進來的 export const）；查不到值的（由參數帶進來、訊息由別的函式組出來、展開別的物件、
//      鍵名用 [ ] 算出來、
//      訊息是宣告之後又被指定過的變數（m = …、m.op = …））
//      要在同一行或緊挨著的上一行寫「寫入：原因」，每次報出筆數。
//   5. useCallbacks() 的結果只能當場解構（const { read, once, write } = useCallbacks()）：存成物件、改名引入、...rest 都報錯；
//      傳輸層以外不能出現 'sendMessage' 字串、不能用 [ ] 取 WebSocketManager 的成員；sendOnce / sendWrite 只能用引入的名字直接呼叫。
//   6. createEventRecordingRequests(…) 的結果只能當場存進一個沒有 export 的名字（const 名字 = …、名字 = …、名字.current = …）；
//      那個名字只能拿來取成員（名字.write(…)、名字.current.once(…)）、用 ! 看有沒有值：改名、解構、包在別的呼叫裡、交出去都報錯。
//      請求層的 .once / .write 與 once / write 同一套規則（原因、op 名字）。
// 看不出來的：名字不像讀取的讀取。由開發環境的檢查補
// （services/replySettle 的 createReadGuard：雲端記成訂閱的請求沒用 read 送，主控台報錯）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const TRANSPORT = ['src/websocket/WebSocketManager.ts', 'src/hooks/useWebSocket.ts', 'src/hooks/useCallbacks.js'];
const HOOK = 'useCallbacks';
const LAYER = 'createEventRecordingRequests';
const SENDERS = { __proto__: null, sendOnce: 'once', sendWrite: 'write' };
const READ_OP = /^(get|list|query|search|fetch)(?![a-z])|(Get|List)$/;
const REASON = /只問一次(（Live: todo）)?：\s*\S/;
const DECLARED = /寫入：\s*\S/;

/** files：{ 'src/…': 原始碼 }。回傳 { errors: ['檔案:行 說明'], counts: { read, once, todo, write, declared } }。 */
export function checkReads(files) {
  const errors = [];
  const counts = { read: 0, once: 0, todo: 0, write: 0, declared: 0 };
  const parsed = new Map();
  const parse = (file) => {
    if (!parsed.has(file))
      parsed.set(file, ts.createSourceFile(file, files[file], ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX));
    return parsed.get(file);
  };
  // 常數的成員的值：file 裡的 const name = { member: '值' }；本檔案沒有就照 import 找到那個檔案的。查不到回 undefined
  const constant = (file, name, member) => {
    let value;
    let from;
    (function walk(node) {
      if (ts.isVariableDeclaration(node) && node.name.getText() === name && node.initializer) {
        let map = node.initializer;
        // Object.freeze({ … })、{ … } as const 都看裡面的物件
        while (map && (ts.isAsExpression(map) || ts.isCallExpression(map)))
          map = ts.isAsExpression(map) ? map.expression : map.arguments[0];
        const found =
          map &&
          ts.isObjectLiteralExpression(map) &&
          map.properties.find((one) => ts.isPropertyAssignment(one) && one.name.getText() === member);
        if (found && ts.isStringLiteralLike(found.initializer)) value = found.initializer.text;
      }
      if (ts.isImportSpecifier(node) && node.name.text === name)
        from = [node.parent.parent.parent.moduleSpecifier.text, (node.propertyName ?? node.name).text];
      ts.forEachChild(node, walk);
    })(parse(file));
    if (value !== undefined || !from) return value;
    const [specifier, exported] = from;
    const tail = specifier.startsWith('.')
      ? path.posix.join(path.posix.dirname(file), specifier)
      : '/' + specifier.replace(/^@\/?/, '');
    const targets = Object.keys(files).filter((one) =>
      one.replace(/\.[jt]sx?$/, '').endsWith(tail.replace(/\.[jt]sx?$/, ''))
    );
    return targets.length === 1 && targets[0] !== file ? constant(targets[0], exported, member) : undefined;
  };
  for (const file of TRANSPORT) {
    if (!files[file]?.includes('sendMessage'))
      errors.push(
        `${file} 找不到 sendMessage：傳輸層搬家或改名了，請更新 tools/check-reads.mjs 的 TRANSPORT（只有這幾個檔案可以呼叫 WebSocketManager.sendMessage）`
      );
  }
  for (const [file, text] of Object.entries(files)) {
    const source = parse(file);
    const lines = text.split('\n');
    const lineOf = (node) => source.getLineAndCharacterOfPosition(node.getStart(source)).line;
    const fail = (node, message) => errors.push(`${file}:${lineOf(node) + 1} ${message}`);
    const each = (visit) =>
      (function walk(node) {
        visit(node);
        ts.forEachChild(node, walk);
      })(source);

    if (!TRANSPORT.includes(file)) {
      const managers = new Set();
      each((node) => {
        if (ts.isImportClause(node) && node.name && /WebSocketManager(\.ts)?$/.test(node.parent.moduleSpecifier.text))
          managers.add(node.name.text);
      });
      each((node) => {
        if ((ts.isIdentifier(node) || ts.isStringLiteralLike(node)) && node.text === 'sendMessage')
          fail(
            node,
            '不能直接呼叫 sendMessage：讀取用 useCallbacks 的 read()，只問一次的讀取用 once()（或 sendOnce）並寫「只問一次：原因」，寫入、指令用 write()（或 sendWrite）'
          );
        if (
          ts.isElementAccessExpression(node) &&
          managers.has(node.expression.getText(source)) &&
          !ts.isStringLiteralLike(node.argumentExpression)
        )
          fail(
            node,
            `${node.expression.getText(source)} 的成員不能用 [ ] 取（看不出取的是不是 sendMessage）：寫成 .名字；發請求用 useCallbacks 的 read() / once() / write()`
          );
      });
    }
    if (file === 'src/hooks/useCallbacks.js' || file === 'src/hooks/useWebSocket.ts') continue;

    // useCallbacks() 只能當場解構：存成物件（api.write(...)）、改名引入、...rest 之後，呼叫處看不出是哪一種送法，也不會被算進筆數
    each((node) => {
      if (!ts.isIdentifier(node) || node.text !== HOOK) return;
      const { parent } = node;
      const imported = ts.isImportSpecifier(parent) && !parent.propertyName;
      const destructured =
        ts.isCallExpression(parent) &&
        parent.expression === node &&
        ts.isVariableDeclaration(parent.parent) &&
        ts.isObjectBindingPattern(parent.parent.name) &&
        !parent.parent.name.elements.some((element) => element.dotDotDotToken);
      if (!imported && !destructured)
        fail(
          node,
          `${HOOK}() 的結果要當場解構：const { read, once, write } = ${HOOK}()，再直接呼叫 read() / once() / write()（不能存成物件、不能改名引入、不能用 ...rest）`
        );
    });

    // 請求層只能當場存進一個沒有 export 的名字；layers 記的是那個名字的寫法（requests、requests.current）
    const made = (value) => value && ts.isCallExpression(value) && value.expression.getText(source) === LAYER;
    const holderOf = (target) =>
      ts.isPropertyAccessExpression(target) && target.name.text === 'current' ? target.expression : target;
    const exported = (declaration) => ts.getCombinedModifierFlags(declaration) & ts.ModifierFlags.Export;
    const layers = new Set();
    each((node) => {
      if (!ts.isIdentifier(node) || node.text !== LAYER) return;
      const { parent } = node;
      if ((ts.isImportSpecifier(parent) && !parent.propertyName) || ts.isFunctionDeclaration(parent)) return;
      const call = made(parent) && parent.expression === node && parent;
      const kept = call && call.parent;
      const target =
        kept && ts.isVariableDeclaration(kept) && !exported(kept)
          ? kept.name
          : kept && ts.isBinaryExpression(kept) && kept.operatorToken.kind === ts.SyntaxKind.EqualsToken
            ? kept.left
            : undefined;
      if (target && ts.isIdentifier(holderOf(target))) layers.add(target.getText(source));
      else
        fail(
          node,
          `${LAYER}() 的結果要當場存進一個沒有 export 的名字（const requests = ${LAYER}(…) 或 requests.current = ${LAYER}(…)），再用 requests.write(…) / requests.current.once(…) 呼叫（不能解構、不能包在別的呼叫裡、不能改名引入、不能 export）`
        );
    });
    // 請求層的名字只能拿來取成員、用 ! 看有沒有值：改名、解構、交出去之後，呼叫處看不出是哪一種送法
    const holders = new Map([...layers].map((layer) => [layer.split('.')[0], layer]));
    each((node) => {
      if (!ts.isIdentifier(node) || !holders.has(node.text)) return;
      const { parent } = node;
      if ((ts.isPropertyAccessExpression(parent) || ts.isPropertyAssignment(parent)) && parent.name === node) return;
      if (ts.isVariableDeclaration(parent) && parent.name === node) return;
      const layer = holders.get(node.text);
      const whole = layer === node.text ? node : parent;
      const at = whole.parent;
      const member = ts.isPropertyAccessExpression(at) && at.expression === whole;
      const stored = ts.isBinaryExpression(at) && at.left === whole && made(at.right);
      const tested = ts.isPrefixUnaryExpression(at) && at.operator === ts.SyntaxKind.ExclamationToken;
      if (whole.getText(source) !== layer || !(member || stored || tested))
        fail(
          node,
          `${layer} 是請求層，只能拿來取成員（${layer}.once(…) / ${layer}.write(…)）：不能改名、解構、當參數或回傳值交出去（交出去後看不出這一筆是讀取還是寫入）`
        );
    });

    // 這個檔案裡各個名字是哪一種送法：useCallbacks() 解構出來的、從 useWebSocket 引入的、本檔案裡只把參數原樣交下去的函式
    const verbs = new Map();
    const bindings = new Set();
    each((node) => {
      if (
        ts.isVariableDeclaration(node) &&
        ts.isObjectBindingPattern(node.name) &&
        node.initializer &&
        ts.isCallExpression(node.initializer) &&
        node.initializer.expression.getText(source) === HOOK
      )
        for (const element of node.name.elements) {
          const verb = (element.propertyName ?? element.name).getText(source);
          if (['read', 'once', 'write'].includes(verb)) {
            verbs.set(element.name.getText(source), verb);
            bindings.add(element.name);
          }
        }
      if (ts.isImportSpecifier(node) && SENDERS[(node.propertyName ?? node.name).text]) {
        verbs.set(node.name.text, SENDERS[(node.propertyName ?? node.name).text]);
        bindings.add(node.name);
        if (node.propertyName) bindings.add(node.propertyName);
      }
    });
    // 呼叫的是哪一種送法：直接的名字，或請求層物件的 .once / .write
    const verbOf = (callee) => {
      if (ts.isIdentifier(callee)) return verbs.get(callee.text);
      if (
        ts.isPropertyAccessExpression(callee) &&
        layers.has(callee.expression.getText(source)) &&
        ['once', 'write'].includes(callee.name.text)
      )
        return callee.name.text;
      return undefined;
    };
    // scope 裡這個名字（或它的成員）有沒有被重新指定：m = …、m.op = …、m[key] = …、m.count++
    const assigned = (scope, name) => {
      let found = false;
      (function walk(node) {
        if (ts.isIdentifier(node) && node.text === name) {
          let whole = node;
          while (
            (ts.isPropertyAccessExpression(whole.parent) || ts.isElementAccessExpression(whole.parent)) &&
            whole.parent.expression === whole
          )
            whole = whole.parent;
          const at = whole.parent;
          if (
            (ts.isBinaryExpression(at) &&
              at.left === whole &&
              at.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
              at.operatorToken.kind <= ts.SyntaxKind.LastAssignment) ||
            ((ts.isPrefixUnaryExpression(at) || ts.isPostfixUnaryExpression(at)) &&
              [ts.SyntaxKind.PlusPlusToken, ts.SyntaxKind.MinusMinusToken].includes(at.operator)) ||
            ts.isDeleteExpression(at)
          )
            found = true;
        }
        ts.forEachChild(node, walk);
      })(scope);
      return found;
    };
    // 只把自己的第一個參數原樣交給 once / write 的函式（const f = (message, cb) => write(message, …)）：呼叫 f 就是那一種送法
    const passing = new Set();
    each((node) => {
      if (!ts.isCallExpression(node) || !['once', 'write'].includes(verbOf(node.expression))) return;
      const [first] = node.arguments;
      if (!first || !ts.isIdentifier(first)) return;
      let fn = node.parent;
      while (fn && !ts.isArrowFunction(fn) && !ts.isFunctionExpression(fn) && !ts.isFunctionDeclaration(fn))
        fn = fn.parent;
      if (!fn || fn.parameters[0]?.name.getText(source) !== first.text || assigned(fn, first.text)) return;
      let holder = fn.parent;
      if (ts.isCallExpression(holder) && holder.expression.getText(source) === 'useCallback') holder = holder.parent;
      const name = ts.isFunctionDeclaration(fn) ? fn.name : ts.isVariableDeclaration(holder) ? holder.name : undefined;
      if (!name || !ts.isIdentifier(name)) return;
      if (exported(name.parent))
        fail(
          name,
          `${name.text} 只是把訊息原樣交給 ${node.expression.getText(source)}()，不能 export：別的檔案呼叫它時看不出這一筆是讀取還是寫入，在發請求的地方直接呼叫 read() / once() / write()`
        );
      verbs.set(name.text, verbOf(node.expression));
      bindings.add(name);
      passing.add(node);
    });

    // op 的值：字面值、常數的成員（查到常數的值）、兩者的三元運算；查不到的回 undefined
    const literal = (value) => {
      if (ts.isStringLiteralLike(value)) return [value.text];
      if (ts.isPropertyAccessExpression(value) && ts.isIdentifier(value.expression)) {
        const found = constant(file, value.expression.text, value.name.text);
        return found === undefined ? undefined : [found];
      }
      if (ts.isConditionalExpression(value)) {
        const [yes, no] = [literal(value.whenTrue), literal(value.whenFalse)];
        return yes && no && [...yes, ...no];
      }
      return undefined;
    };
    const declared = (identifier) => {
      let found;
      const look = (node) => {
        if (
          ts.isVariableDeclaration(node) &&
          node.name.getText(source) === identifier.text &&
          node.getStart(source) < identifier.getStart(source)
        )
          found = node;
        else if (!ts.isFunctionLike(node)) ts.forEachChild(node, look);
      };
      for (let scope = identifier.parent; scope && !found; scope = scope.parent) ts.forEachChild(scope, look);
      return found;
    };
    // 這一筆送的 op：訊息沒有 op（只有 action 的指令）回空陣列；查不到值的（訊息不是寫在這裡的物件、op 由參數帶進來、展開了別的物件）回 undefined
    const opsOf = (call) => {
      let [message] = call.arguments;
      if (message && ts.isStringLiteralLike(message)) return [message.text];
      if (message && ts.isIdentifier(message)) {
        // 訊息是變數：宣告之後沒有再被指定（整個換掉、改成員），才照宣告處寫的物件查
        const declaration = declared(message);
        const fixed = declaration && !assigned(declaration.parent.parent.parent, message.text);
        message = fixed ? declaration.initializer : undefined;
      }
      if (!message || !ts.isObjectLiteralExpression(message)) return undefined;
      // 鍵名比的是名字本身（op、'op' 是同一個鍵）；[ ] 算出來的鍵看不出是不是 op，當成查不到
      if (message.properties.some((one) => one.name && ts.isComputedPropertyName(one.name))) return undefined;
      const op = message.properties.find((one) => one.name?.text === 'op');
      // 沒有 op：展開了別的物件就當成查不到
      if (!op) return message.properties.some(ts.isSpreadAssignment) ? undefined : [];
      return ts.isPropertyAssignment(op) ? literal(op.initializer) : undefined;
    };
    // 同一行，或緊挨著的上一行起連續的註解行
    const reason = (call, pattern) => {
      const at = lineOf(call);
      const found = [lines[at].includes('//') ? lines[at].slice(lines[at].indexOf('//')) : ''];
      for (let above = at - 1; above >= 0 && /^\s*(\/\/|\/\*|\*)/.test(lines[above]); above--) found.push(lines[above]);
      return found.map((line) => pattern.exec(line)).find(Boolean);
    };

    each((node) => {
      if (ts.isIdentifier(node) && SENDERS[node.text] && !verbs.has(node.text) && !bindings.has(node))
        fail(
          node,
          `${node.text} 要從 hooks/useWebSocket 引入後直接呼叫（import { ${node.text} }）：經別的物件取的，看不出是哪一種送法`
        );
      // 轉手、改名
      const handed =
        (ts.isIdentifier(node) && verbs.has(node.text) && verbs.get(node.text) !== 'read' && !bindings.has(node)) ||
        (ts.isPropertyAccessExpression(node) && verbOf(node) && !ts.isIdentifier(node));
      if (handed && !(ts.isPropertyAccessExpression(node.parent) && node.parent.name === node)) {
        const { parent } = node;
        const verb = verbOf(node);
        const called = ts.isCallExpression(parent) && parent.expression === node;
        const dependency =
          ts.isArrayLiteralExpression(parent) &&
          ts.isCallExpression(parent.parent) &&
          parent.parent.arguments[1] === parent &&
          /^use[A-Z]/.test(parent.parent.expression.getText(source));
        // 放進物件只有一種情況可以：當場交給請求層（createEventRecordingRequests 的第一個參數），鍵名是同一個字
        const toLayer =
          ts.isObjectLiteralExpression(parent.parent) &&
          ts.isCallExpression(parent.parent.parent) &&
          parent.parent.parent.arguments[0] === parent.parent &&
          parent.parent.parent.expression.getText(source) === LAYER;
        const sameKey =
          toLayer &&
          (ts.isShorthandPropertyAssignment(parent) ||
            (ts.isPropertyAssignment(parent) && parent.initializer === node && parent.name.text === verb));
        const key = ts.isPropertyAssignment(parent) && parent.name === node;
        if (!called && !dependency && !sameKey && !key)
          fail(
            node,
            `${node.getText(source)} 不能改名或當參數轉手（轉手後看不出這一筆是讀取還是寫入）：在發請求的地方直接呼叫 read() / once() / write()；交給請求層只能寫在 ${LAYER}({ ${verb}: … }, …) 的第一個參數裡`
          );
      }
      if (!ts.isCallExpression(node)) return;
      const verb = verbOf(node.expression);
      if (verb === 'read') counts.read++;
      if (passing.has(node) || !['once', 'write'].includes(verb)) return;
      if (verb === 'once') {
        const given = reason(node, REASON);
        counts.once++;
        if (given?.[1]) counts.todo++;
        if (!given)
          fail(
            node,
            'once() 沒有寫原因：在同一行或緊挨著的上一行用註解寫「// 只問一次：原因」（等雲端接上 live() 就該改成 read 的寫「// 只問一次（Live: todo）：原因」）。畫面要跟著資料變就改用 read()'
          );
        return;
      }
      counts.write++;
      const ops = opsOf(node);
      if (!ops) {
        if (reason(node, DECLARED)) counts.declared++;
        else
          fail(
            node,
            'write() 送的 op 查不到值：把 op 寫成字面值或常數的成員（const OPS = { … } 的 OPS.名字）；真的由別處帶進來的，在同一行或緊挨著的上一行用註解寫「// 寫入：原因」。讀取要改用 read() / once()'
          );
      }
      for (const op of (ops ?? []).filter((one) => READ_OP.test(one)))
        fail(
          node,
          `write() 送的 op「${op}」是讀取：改用 read()（資料變了畫面自己更新）；只要這一次的結果就用 once() 並寫「// 只問一次：原因」`
        );
    });
  }
  return { errors, counts };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const list = (directory) =>
    fs
      .readdirSync(path.join(root, directory), { withFileTypes: true })
      .flatMap((entry) =>
        entry.isDirectory()
          ? list(`${directory}/${entry.name}`)
          : /\.[jt]sx?$/.test(entry.name)
            ? [`${directory}/${entry.name}`]
            : []
      );
  const files = Object.fromEntries(list('src').map((file) => [file, fs.readFileSync(path.join(root, file), 'utf8')]));
  const { errors, counts } = checkReads(files);
  if (errors.length) {
    console.error('雲端請求只有 read() / once() / write() 三種送法（見 AGENTS.md、hooks/useCallbacks.js）。請修正：');
    errors.forEach((error) => console.error('  ' + error));
    process.exit(1);
  }
  console.log(
    `reads ok: read ${counts.read}、once ${counts.once}（其中 ${counts.todo} 筆 Live: todo，等雲端接上 live()）、write ${counts.write}（其中 ${counts.declared} 筆 op 由別處帶進來，寫了「寫入：原因」）`
  );
}
