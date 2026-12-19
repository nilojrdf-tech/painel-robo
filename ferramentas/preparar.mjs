// Prepara a pasta local/ (fora do git) e liga o verificador antes de cada commit.
//   node ferramentas/preparar.mjs
// Nunca sobrescreve: o que já existe em local/ fica como está.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const local = path.join(raiz, "local");
const feito = [];
const copiar = (de, para) => {
  const destino = path.join(local, para);
  if (fs.existsSync(destino)) return;
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  fs.copyFileSync(path.join(raiz, de), destino);
  feito.push(`local/${para}`);
};

for (const p of ["atividade", "progresso", "robo"]) fs.mkdirSync(path.join(local, p), { recursive: true });
copiar("exemplos/projetos.exemplo.json", "projetos.json");
const pastaLogos = path.join(raiz, "exemplos", "logos");
if (fs.existsSync(pastaLogos)) for (const l of fs.readdirSync(pastaLogos)) copiar(`exemplos/logos/${l}`, `logos/${l}`);
copiar("robo/config.exemplo.json", "robo/config.json");
copiar("robo/robo_settings.exemplo.json", "robo/robo_settings.json");
if (!fs.existsSync(path.join(local, "robo", "PAUSAR"))) { fs.writeFileSync(path.join(local, "robo", "PAUSAR"), ""); feito.push("local/robo/PAUSAR (o robô começa pausado)"); }
const termos = path.join(local, "termos-proibidos.txt");
if (!fs.existsSync(termos)) {
  fs.writeFileSync(termos, "# Um termo por linha: nomes de clientes, de projetos, seu usuário, caminhos da sua máquina...\n# O verificador barra o commit que tiver qualquer um deles. Este arquivo nunca vai para o git.\n");
  feito.push("local/termos-proibidos.txt");
}

// Ganchos: o mesmo exemplo, com o caminho desta pasta em TODOS os comandos (registrar.mjs e empurrador.mjs).
// Como o resto: se o arquivo já existe, fica como está.
const destinoGanchos = path.join(local, "ganchos-settings.json");
if (!fs.existsSync(destinoGanchos)) {
  const pastaGanchos = path.join(raiz, "ganchos").replace(/\\/g, "/");
  const cfg = fs.readFileSync(path.join(raiz, "ganchos", "config-usuario.exemplo.json"), "utf8").split("CAMINHO/DO/PainelRobo/ganchos").join(pastaGanchos);
  fs.writeFileSync(destinoGanchos, cfg);
  feito.push("local/ganchos-settings.json (o bloco \"hooks\" para o settings.json do Claude Code)");
}

const g = spawnSync("git", ["config", "core.hooksPath", ".githooks"], { cwd: raiz, encoding: "utf8" });
feito.push(g.status === 0 ? "verificador ligado antes de cada commit (git config core.hooksPath .githooks)" : "AVISO: não deu para ligar o verificador (isto é um clone git?)");

console.log("Pronto:\n" + feito.map((f) => "  - " + f).join("\n"));
console.log("\nAgora: edite local/projetos.json, local/robo/config.json e local/termos-proibidos.txt (veja o README).");
