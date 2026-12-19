export type Tarefa = { nome: string; percentual: number; estado: string; situacao?: string; previsao?: string }
export type Marco = { nome: string; minutos: number; aviso?: string }
export type Andamento = { palavra_dono?: string; atualizado: string; referencia?: string; marcos?: Marco[]; aviso?: string; tarefas: Tarefa[] }

declare module 'claude-code' {
  interface PluginState {
    'painel-andamento': { dados: Shaped<Andamento | null>; pulso: Shaped<number> }
  }
}
