// Baixa o gitleaks (versão fixa) para local/ferramentas/gitleaks/, dentro do projeto e fora do git.
// Com ele, o verificador acha segredos mesmo com o Docker desligado.
//
//   node ferramentas/baixar-gitleaks.mjs        (ou: npm run baixar-gitleaks)
//
// Baixa do GitHub oficial do gitleaks e confere a soma SHA-256 com a soma fixa abaixo: se não bater,
// apaga o que baixou e para. Não instala nada no sistema e não mexe no PATH.
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { RAIZ, pastaLocal } from "./pasta-local.mjs";

export const VERSAO = "8.30.1";
// Somas do arquivo gitleaks_8.30.1_checksums.txt da versão oficial.
const SOMAS = {
  "linux_x64.tar.gz": "551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb",
  "linux_arm64.tar.gz": "e4a487ee7ccd7d3a7f7ec08657610aa3606637dab924210b3aee62570fb4b080",
  "darwin_x64.tar.gz": "dfe101a4db2255fc85120ac7f3d25e4342c3c20cf749f2c20a18081af1952709",
  "darwin_arm64.tar.gz": "b40ab0ae55c505963e365f271a8d3846efbc170aa17f2607f13df610a9aeb6a5",
  "windows_x64.zip": "d29144deff3a68aa93ced33dddf84b7fdc26070add4aa0f4513094c8332afc4e",
  "windows_arm64.zip": "b95f5e4f5c425cedca7ee203d9afd29597e692c4924a12ed42f970537c72cc0f",
};

// Sempre no local/ da pasta principal: as pastas do .trabalho usam o mesmo.
export const PASTA_GITLEAKS = path.join(pastaLocal(), "ferramentas", "gitleaks");
export const EXE_GITLEAKS = path.join(PASTA_GITLEAKS, process.platform === "win32" ? "gitleaks.exe" : "gitleaks");

function arquivoDaMaquina() {
  const so = { win32: "windows", linux: "linux", darwin: "darwin" }[process.platform];
  const arq = { x64: "x64", arm64: "arm64" }[process.arch];
  const nome = so && arq ? `${so}_${arq}.${so === "windows" ? "zip" : "tar.gz"}` : null;
  if (!nome || !SOMAS[nome]) throw new Error(`não há gitleaks pronto para ${process.platform}/${process.arch}; instale à mão (github.com/gitleaks/gitleaks)`);
  return nome;
}

async function main() {
  const nome = arquivoDaMaquina();
  const url = `https://github.com/gitleaks/gitleaks/releases/download/v${VERSAO}/gitleaks_${VERSAO}_${nome}`;
  console.log(`baixando ${url}`);
  const r = await fetch(url);
  if (!r.ok) throw new Error(`download falhou: HTTP ${r.status}`);
  const dados = Buffer.from(await r.arrayBuffer());
  const soma = crypto.createHash("sha256").update(dados).digest("hex");
  if (soma !== SOMAS[nome]) throw new Error(`a soma SHA-256 não bate (esperada ${SOMAS[nome]}, veio ${soma}); nada foi instalado`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "gitleaks-"));
  try {
    const pacote = path.join(tmp, nome);
    fs.writeFileSync(pacote, dados);
    // tar do Windows (System32) abre .zip; no Linux e no Mac, o tar abre .tar.gz.
    const tar = process.platform === "win32" ? path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe") : "tar";
    const x = spawnSync(tar, ["-xf", pacote, "-C", tmp], { encoding: "utf8" });
    const exe = path.join(tmp, path.basename(EXE_GITLEAKS));
    if (x.status !== 0 || !fs.existsSync(exe)) throw new Error(`não consegui abrir o pacote: ${(x.stderr || x.error || "").toString().trim()}`);
    fs.mkdirSync(PASTA_GITLEAKS, { recursive: true });
    fs.copyFileSync(exe, EXE_GITLEAKS);
    if (process.platform !== "win32") fs.chmodSync(EXE_GITLEAKS, 0o755);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  const v = spawnSync(EXE_GITLEAKS, ["version"], { encoding: "utf8" });
  console.log(`gitleaks ${String(v.stdout || "").trim()} pronto em ${path.relative(RAIZ, EXE_GITLEAKS)} (soma conferida).`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error("ERRO: " + e.message); process.exit(1); });
}
