import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { neon } from "@neondatabase/serverless";
import { hashPassword, isValidEmail, isValidPassword, normalizeEmail } from "../netlify/functions/lib/security.mjs";

async function promptSecret(label) {
  if (!stdin.isTTY || typeof stdin.setRawMode !== "function") {
    throw new Error("Execute este comando em um terminal interativo para informar a senha com segurança.");
  }
  stdout.write(label);
  stdin.setRawMode(true);
  stdin.resume();
  stdin.setEncoding("utf8");
  return new Promise((resolve, reject) => {
    let value = "";
    const cleanup = () => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.removeListener("data", onData);
    };
    const onData = (key) => {
      if (key === "\u0003") {
        cleanup();
        stdout.write("\n");
        reject(new Error("Operação cancelada."));
      } else if (key === "\r" || key === "\n") {
        cleanup();
        stdout.write("\n");
        resolve(value);
      } else if (key === "\u007f" || key === "\b") {
        value = value.slice(0, -1);
      } else {
        value += key;
      }
    };
    stdin.on("data", onData);
  });
}

if (!process.env.DATABASE_URL) {
  throw new Error("Defina DATABASE_URL com a string de conexão do Neon antes de executar o bootstrap.");
}

const prompt = createInterface({ input: stdin, output: stdout });
try {
  const fullName = (await prompt.question("Nome completo do administrador: ")).trim();
  const email = normalizeEmail(await prompt.question("E-mail do administrador: "));
  if (!fullName || fullName.length > 120 || !isValidEmail(email)) {
    throw new Error("Informe um nome (até 120 caracteres) e um e-mail válido.");
  }
  prompt.close();
  const password = await promptSecret("Senha inicial (mínimo 12 caracteres): ");
  if (!isValidPassword(password)) throw new Error("A senha deve ter entre 12 e 128 caracteres.");
  const passwordHash = await hashPassword(password);
  const sql = neon(process.env.DATABASE_URL);
  const created = await sql`select bootstrap_first_admin(${email}, ${fullName}, ${passwordHash}) as id`;
  if (!created[0]?.id) throw new Error("O administrador não foi criado.");
  console.log(`Administrador criado com sucesso (ID: ${created[0].id}).`);
} finally {
  prompt.close();
}
