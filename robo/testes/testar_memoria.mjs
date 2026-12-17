import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pathToFileURL } from "node:url";
import { portaLivre } from "./porta_livre.mjs";
const PORTA = await portaLivre();
const R = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."); // pasta do código do robô
const S = path.dirname(fileURLToPath(import.meta.url)); // pasta dos testes (Claude falso)
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "memoria-"));
const robo = path.join(tmp, "robo"); fs.mkdirSync(robo);
process.env.ROBO_DADOS = robo; // dados do teste ficam na pasta temporária
for (const f of fs.readdirSync(R).filter((f) => f.endsWith(".mjs"))) fs.copyFileSync(path.join(R, f), path.join(robo, f));
fs.writeFileSync(path.join(robo, "robo_settings.json"), "{}");
fs.writeFileSync(path.join(robo, "config.json"), JSON.stringify({ pastaBase: "..", maxCiclos: 1, porta: PORTA, intervaloSegundos: 3600 }));
const conf = (nome, ok, extra = "") => console.log(`${ok ? "OK    " : "FALHOU"} ${nome}${ok ? "" : "  " + String(extra).slice(0, 500)}`);
const g = (cwd, ...a) => spawnSync("git", a, { cwd, encoding: "utf8" });
const proj = path.join(tmp, "Proj"); fs.mkdirSync(proj); g(proj, "init", "-q", "-b", "trabalho"); g(proj, "config", "user.name", "t"); g(proj, "config", "user.email", "t@t");
fs.writeFileSync(path.join(proj, "x.txt"), "x"); g(proj, "add", "."); g(proj, "commit", "-qm", "base");

const M = await import(pathToFileURL(path.join(robo, "memoria.mjs")).href);
// --- unidade
conf("extrai APRENDIZADO e LEARNED", M.extrairAprendizados("bla\nAPRENDIZADO: um\n - LEARNED: dois\nRESULTADO: OK").join("|") === "um|dois");
for (const [txt, seg] of [[`use o token ${"ghp" + "_" + "1234567890abcdefghijklmnopqrstuv"} para isso`, 1], ["senha: hunter2abc é a do banco", 1], ["postgres://app:s3nh4@localhost/db é a conexão", 1],
  ["chave AKIAIOSFODNN7EXAMPLE1234 da AWS", 1], ["-----BEGIN RSA PRIVATE KEY----- em tal lugar", 1], ["o hash 3f7a9c2e8b1d4f6a0c5e7b9d2f4a6c8e0b1d3f5a é o do commit", 1],
  ["a migration 20240101_0012_politica_de_acesso_e_indices é a cabeça", 0], ["os testes rodam com backend/.venv/Scripts/python.exe -m pytest -q", 0], ["o token CSRF é validado no middleware de sessão", 0]])
  conf(`segredo? ${seg ? "sim" : "não"}: ${txt.slice(0, 45)}`, M.pareceSegredo(txt) === !!seg);
let p = M.proporDescobertas(["Os testes do backend rodam de dentro de backend/", "segunda lição válida aqui", "terceira ignorada"], { tarefa: "T1", area: "banco" });
conf("propõe no máximo 2 por tarefa, com tarefa, área e data", p.length === 2 && p[0].tarefa === "T1" && p[0].area === "banco" && p[0].quando > 0);
p = M.proporDescobertas(["OS TESTES do backend rodam de dentro de backend!", "senha=abc12345 do admin"], { tarefa: "T2" });
conf("duplicata (caixa/pontuação) e segredo não entram", p.length === 0 && p.recusadas.length === 1, JSON.stringify(p));
conf("propostas ficam em quarentena (fora do DESCOBERTAS.md)", M.lerPendentes().length === 2 && M.lerDescobertas().length === 0 && !fs.existsSync(M.ARQ_DESCOBERTAS));
const k0 = M.lerPendentes()[0].chave;
M.aprovar(k0, "Os testes do backend rodam de dentro de backend/ (editado)", "global");
const md = fs.readFileSync(M.ARQ_DESCOBERTAS, "utf8");
conf("aprovar grava com área escolhida, texto editado, tarefa e data", /^- \[global\] Os testes do backend rodam de dentro de backend\/ \(editado\)  \(T1, \d{2}\/\d{2}\/\d{4}\)$/m.test(md), md);
let erro = ""; try { M.aprovar(M.lerPendentes()[0].chave, "senha: abcdef123 do banco", "banco"); } catch (e) { erro = e.message; }
conf("aprovar texto editado com cara de segredo é recusado", /cara de senha/.test(erro));
M.aprovar(M.lerPendentes()[0].chave, "", "banco");
M.adicionar("a tela do frontend usa React com Vite e build em dist/", "front");
const blocoBanco = M.blocoMemoria("banco"), blocoOps = M.blocoMemoria("ops");
conf("prompt da área banco: global + banco, sem front (banco primeiro)", /\[banco\] segunda/.test(blocoBanco) && /\[global\]/.test(blocoBanco) && !/\[front\]/.test(blocoBanco) && blocoBanco.indexOf("[banco]") < blocoBanco.indexOf("[global]"), blocoBanco);
conf("prompt de outra área: só global", /\[global\]/.test(blocoOps) && !/\[banco\]|\[front\]/.test(blocoOps), blocoOps);
erro = ""; try { M.adicionar("os testes do backend rodam de dentro de backend/ (editado)"); } catch (e) { erro = e.message; }
conf("duplicata na escrita direta é recusada", /já está/.test(erro));
// teto de 40
for (let i = 0; i < 37; i++) M.adicionar(`lição de enchimento número ${i} para testar o teto`, "global");
conf("memória chega a 40", M.lerDescobertas().length === 40);
M.proporDescobertas(["lição que chega com a memória cheia demais"], { tarefa: "T9", area: "banco" });
const kCheia = M.lerPendentes().find((x) => x.tarefa === "T9").chave;
erro = ""; try { M.aprovar(kCheia); } catch (e) { erro = e.message; }
conf("41ª não entra sem remover outra", /cheia/.test(erro) && M.lerDescobertas().length === 40);
erro = ""; try { M.adicionar("mais uma lição escrita à mão aqui"); } catch (e) { erro = e.message; }
conf("escrever à mão também respeita o teto", /cheia/.test(erro));

// --- tela
const app = spawn(process.execPath, [path.join(robo, "robo_app.mjs")], { cwd: robo, stdio: "ignore" });
fs.writeFileSync(path.join(robo, "PAUSAR"), "");
fs.writeFileSync(path.join(robo, "FILA_ATUAL.md"), "# fila\n");
await new Promise((r) => setTimeout(r, 2500));
const U = `http://127.0.0.1:${PORTA}`;
let pag = await (await fetch(U + "/")).text(), token = pag.match(/name="token" value="([0-9a-f]+)"/)[1];
const post = async (rota, campos) => { const r = await fetch(U + rota, { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded", origin: U }, body: new URLSearchParams({ token, ...campos }) });
  pag = await (await fetch(U + "/")).text(); token = pag.match(/name="token" value="([0-9a-f]+)"/)[1]; const av = pag.match(/<div class="aviso (bom|mau)">([^<]*)<\/div>/); return { status: r.status, aviso: av && { ok: av[1] === "bom", texto: av[2] } }; };
try {
  conf("tela mostra 40/40, proposta esperando e botão Aprovar desabilitado", /40\/40 lições · 1 para aprovar/.test(pag) && /<button class="mini bom" disabled[^>]*>Aprovar/.test(pag) && /Memória cheia/.test(pag));
  let r = await post("/memoria/aprovar", { chave: kCheia, area: "banco" });
  conf("aprovar pela tela com a memória cheia é recusado", r.aviso && !r.aviso.ok && /cheia/.test(r.aviso.texto));
  const kRem = M.lerDescobertas().find((d) => /número 0 /.test(d.texto)).chave;
  r = await post("/memoria/remover", { chave: kRem });
  conf("remover pela tela libera espaço", r.aviso?.ok && M.lerDescobertas().length === 39);
  r = await post("/memoria/aprovar", { chave: kCheia, area: "banco", texto: "lição que chegou com a memória cheia (aprovada depois)" });
  conf("depois de remover, aprova pela tela (texto editado)", r.aviso?.ok && M.lerDescobertas().length === 40 && M.lerPendentes().length === 0);
  M.proporDescobertas(["proposta que vai ser descartada na tela"], { tarefa: "T10" });
  pag = await (await fetch(U + "/")).text(); token = pag.match(/name="token" value="([0-9a-f]+)"/)[1];
  r = await post("/memoria/descartar", { chave: M.lerPendentes()[0].chave });
  conf("descartar pela tela", r.aviso?.ok && M.lerPendentes().length === 0);
  const semToken = await fetch(U + "/memoria/nova", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", origin: U }, body: "texto=lição+sem+token+nenhum+aqui&area=global" });
  conf("sem token: 403", semToken.status === 403);
} finally { app.kill(); fs.rmSync(path.join(robo, "PAUSAR"), { force: true }); }

// --- robô de ponta a ponta com o Claude falso
for (const d of M.lerDescobertas()) if (/enchimento|cheia/.test(d.texto)) M.remover(d.chave);
fs.writeFileSync(path.join(robo, "FILA_ATUAL.md"), "- [ ] T20 | ALTA | Area: banco | Depende: nenhuma | Pasta: Proj | Tarefa que aprende algo\n");
const PROMPT = path.join(tmp, "prompt.txt");
const rr = spawnSync(process.execPath, [path.join(robo, "empurrar_claude.mjs")], { cwd: robo, encoding: "utf8", timeout: 120000,
  env: { ...process.env, FILA: path.join(robo, "FILA_ATUAL.md"), CLAUDE_CMD: `node "${path.join(S, "claude_falso.mjs")}"`, FAKE_MODO: "aprende", FAKE_PROMPT: PROMPT } });
const prompt = fs.readFileSync(PROMPT, "utf8");
conf("prompt leva a memória (global + banco, sem front)", /MEMÓRIA DO PROJETO/.test(prompt) && /\[banco\] segunda lição/.test(prompt) && /\[global\] Os testes/.test(prompt) && !/\[front\]/.test(prompt), prompt.slice(0, 900));
conf("prompt pede APRENDIZADO e proíbe editar a memória", /APRENDIZADO: <a lição/.test(prompt) && /nem a memória do projeto/.test(prompt));
const pend = M.lerPendentes();
conf("robô propõe a lição (duplicada da memória? não) e recusa o segredo", pend.length === 1 && /com o Python da venv/.test(pend[0].texto) && pend[0].tarefa === "T20" && pend[0].area === "banco", JSON.stringify(pend));
const diario = JSON.parse(fs.readFileSync(path.join(robo, "diario", fs.readdirSync(path.join(robo, "diario"))[0]), "utf8"));
conf("diário registra aprendizados e recusas", Array.isArray(diario.aprendizados) && diario.aprendizadosRecusados?.includes("parece segredo") && /\[~\] T20/.test(fs.readFileSync(path.join(robo, "FILA_ATUAL.md"), "utf8")), JSON.stringify({ a: diario.aprendizados, r: diario.aprendizadosRecusados, out: rr.stdout.slice(-300) }));
conf("a 3ª linha APRENDIZADO foi ignorada", !pend.some((x) => /terceira/.test(x.texto)));
conf("nada da memória entrou no git do projeto", !/DESCOBERTAS|descobertas/.test(g(proj, "ls-files").stdout) && !fs.existsSync(path.join(proj, "DESCOBERTAS.md")));
