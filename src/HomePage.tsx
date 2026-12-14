'use client';

import React, { useEffect, useState, useRef } from 'react';
import FormularioAgendamento from './components/FormularioAgendamento';
import GraficoUtilizacao from './components/GraficoUtilizacao';
import './App.css';

// Utility function to calculate the end date
const calcularDataTermino = (dataInicioStr: string, diasNecessarios: number): Date => {
    // 1. Convert the YYYY-MM-DD string to a Date object
    const data = new Date(dataInicioStr + 'T00:00:00');
    data.setDate(data.getDate() + (diasNecessarios - 1));
    return data;
};

const getPcTagClass = (pcNumero: string): string => {
    if (pcNumero.startsWith('PC 076')) return 'red';
    if (pcNumero === 'PC 094') return 'blue';
    if (pcNumero === 'PC 082') return 'orange';
    if (pcNumero === 'PC 095') return 'purple';
    return 'green';
};

interface Agendamento {
    id: number;
    data_inicio: string;
    dias_necessarios: number;
    pc_numero: string;
    agendado_por: string;
}

export default function HomePage() {
    const [agendamentos, setAgendamentos] = useState<Agendamento[]>([]);
    const [agendamentosFinalizados, setAgendamentosFinalizados] = useState<Agendamento[]>([]);
    const [totalAgendamentos, setTotalAgendamentos] = useState<number>(0);
    const [loading, setLoading] = useState(true);

    // Referência para função de atualização da disponibilidade
    const atualizarDisponibilidadeRef = useRef<null | (() => void)>(null);

    // Função para ser passada ao FormularioAgendamento
    const setAtualizarDisponibilidade = (fn: () => void) => {
        atualizarDisponibilidadeRef.current = fn;
    };

    const fetchAgendamentos = async () => {
        setLoading(true);
        try {
            const response = await fetch('/api/agendamentos');
            if (response.ok) {
                const data = await response.json();
                setAgendamentos(data.agendamentos || data);
                setAgendamentosFinalizados(data.agendamentosFinalizados || []);
                setTotalAgendamentos(data.totalAgendamentos || 0);
            }
        } catch (error) {
            console.error("Erro ao carregar agendamentos:", error);
        } finally {
            setLoading(false);
        }
    };

    const handleCancelamento = async (id: number, tentativaComPinSalvo: boolean = true): Promise<void> => {
        // Tenta usar o PIN salvo primeiro, caso esteja disponível
        let pinDigitado = '';
        if (tentativaComPinSalvo) {
            pinDigitado = localStorage.getItem('user_pin') || '';
        }

        // Se não houver PIN salvo ou se esta for uma tentativa após falha, solicita ao usuário
        if (!pinDigitado) {
            pinDigitado = prompt("Para cancelar, digite o PIN de liberação:") || '';
            if (!pinDigitado) {
                alert("Operação cancelada.");
                return;
            }
        }

        try {
            const response = await fetch(`/api/agendamentos?id=${id}`, {
                method: 'DELETE',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ pinDigitado }),
            });

            const result = await response.json();

            if (response.ok) {
                alert(`Agendamento ${id} cancelado com sucesso!`);
                fetchAgendamentos();
                // Se a resposta indicar refreshDisponiveis, força atualização global
                if (result.refreshDisponiveis && atualizarDisponibilidadeRef.current) {
                    atualizarDisponibilidadeRef.current();
                }
            } else if (response.status === 403) {
                // PIN incorreto - se foi tentativa com PIN salvo, tenta novamente pedindo ao usuário
                if (tentativaComPinSalvo && localStorage.getItem('user_pin')) {
                    alert(`O PIN salvo não corresponde a este agendamento. Por favor, digite o PIN correto.`);
                    // Chama recursivamente sem usar o PIN salvo
                    return handleCancelamento(id, false);
                } else {
                    alert(`Falha no Cancelamento: ${result.error || 'PIN incorreto.'}`);
                }
            } else if (response.status === 404) {
                alert(`Falha no Cancelamento: ${result.error || 'Agendamento não encontrado.'}`);
            } else {
                alert(`Erro ao cancelar: ${result.error || 'Erro desconhecido.'}`);
            }

        } catch (error) {
            console.error("Erro na requisição DELETE:", error);
            alert("Erro de conexão com o servidor ao tentar cancelar.");
        }
    };

    const handleExtensao = async (id: number, tentativaComPinSalvo: boolean = true): Promise<void> => {
        // Solicitar quantos dias de extensão
        const diasExtensaoStr = prompt("Quantos dias deseja estender o agendamento? (1-15)");
        if (!diasExtensaoStr) {
            alert("Operação cancelada.");
            return;
        }

        const diasExtensao = parseInt(diasExtensaoStr);
        if (isNaN(diasExtensao) || diasExtensao < 1 || diasExtensao > 15) {
            alert("Número de dias inválido. Deve ser entre 1 e 15.");
            return;
        }

        // Tenta usar o PIN salvo primeiro, caso esteja disponível
        let pinDigitado = '';
        if (tentativaComPinSalvo) {
            pinDigitado = localStorage.getItem('user_pin') || '';
        }

        // Se não houver PIN salvo ou se esta for uma tentativa após falha, solicita ao usuário
        if (!pinDigitado) {
            pinDigitado = prompt("Para estender, digite o PIN de liberação:") || '';
            if (!pinDigitado) {
                alert("Operação cancelada.");
                return;
            }
        }

        try {
            const response = await fetch('/api/agendamentos', {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ id, diasExtensao, pinDigitado }),
            });

            const result = await response.json();

            if (response.ok) {
                alert(`Agendamento ${id} estendido com sucesso! Novo total de dias: ${result.novosDiasNecessarios}`);
                fetchAgendamentos();
                // Se a resposta indicar refreshDisponiveis, força atualização global
                if (result.refreshDisponiveis && atualizarDisponibilidadeRef.current) {
                    atualizarDisponibilidadeRef.current();
                }
            } else if (response.status === 409) {
                const conflito = result.conflito;
                const dataFim = new Date(conflito.data_inicio);
                dataFim.setDate(dataFim.getDate() + conflito.dias_necessarios);
                alert(
                    `❌ Não é possível estender!\n\n` +
                    `${result.message}\n` +
                    `Reservado por: ${conflito.agendado_por}\n` +
                    `Período: ${new Date(conflito.data_inicio).toLocaleDateString('pt-BR')} até ${dataFim.toLocaleDateString('pt-BR')}`
                );
            } else if (response.status === 403) {
                // PIN incorreto - se foi tentativa com PIN salvo, tenta novamente pedindo ao usuário
                if (tentativaComPinSalvo && localStorage.getItem('user_pin')) {
                    alert(`O PIN salvo não corresponde a este agendamento. Por favor, digite o PIN correto.`);
                    // Chama recursivamente sem usar o PIN salvo
                    return handleExtensao(id, false);
                } else {
                    alert(`Falha na Extensão: ${result.error || 'PIN incorreto.'}`);
                }
            } else if (response.status === 404) {
                alert(`Falha na Extensão: ${result.error || 'Agendamento não encontrado.'}`);
            } else {
                alert(`Erro ao estender: ${result.error || 'Erro desconhecido.'}`);
            }

        } catch (error) {
            console.error("Erro na requisição PATCH:", error);
            alert("Erro de conexão com o servidor ao tentar estender.");
        }
    };

    useEffect(() => {
        fetchAgendamentos();
    }, []);

    // Adiciona integração global para forçar atualização da lista de PCs disponíveis

    // Get the current year dynamically for the copyright notice
    const currentYear = new Date().getFullYear();

    // Lógica para filtrar agendamentos expirados
    const hoje = new Date();
    hoje.setHours(0, 0, 0, 0); // Zera o horário para a comparação ser somente por data

    const agendamentosValidos = agendamentos.filter(agendamento => {
        const dataTermino = calcularDataTermino(agendamento.data_inicio, agendamento.dias_necessarios);
        return dataTermino >= hoje;
    });

    return (
        <main className="app-container">
            <div className="main-card">
                <header className="header">
                    <div className="header-logo-container">
                        <div>
                            <h1 className="header-title">Agendamento de Servidores</h1>
                            <p className="header-subtitle">Laboratório de Sistemas de Energia Elétrica</p>
                        </div>
                    </div>
                </header>
                <div className="content-section">
                    <FormularioAgendamento onAgendamentoSucesso={fetchAgendamentos} setAtualizarDisponibilidade={setAtualizarDisponibilidade} />

                    <h2 className="section-title">
                        Agendamentos Existentes
                        <span className="total-agendamentos-badge">
                            {totalAgendamentos > 0 && ` • Total de usos: ${totalAgendamentos.toLocaleString('pt-BR')}`}
                        </span>
                    </h2>

                    {loading ? (
                        <p>Carregando agendamentos...</p>
                    ) : (
                        <div className="table-container">
                            <table className="agendamentos-table">
                                <thead>
                                <tr>
                                    <th>Início</th> {/* Simplificado */}
                                    <th>Término</th> {/* Novo título */}
                                    <th>Nº PC</th>
                                    <th>Agendado por</th>
                                    <th>Ação</th>
                                </tr>
                                </thead>
                                <tbody>
                                {agendamentosValidos.map((agendamento) => {
                                    // Formata a data de início para exibição
                                    const dataInicioFormatada = agendamento.data_inicio ? new Date(agendamento.data_inicio + 'T00:00:00').toLocaleDateString('pt-BR', {timeZone: 'UTC'}) : '';

                                    // Calcula a data de término para exibição
                                    const dataTermino = calcularDataTermino(agendamento.data_inicio, agendamento.dias_necessarios);
                                    const dataTerminoFormatada = dataTermino.toLocaleDateString('pt-BR', {timeZone: 'UTC'});

                                    return (
                                        <tr key={agendamento.id}>
                                            <td data-label="Início">{dataInicioFormatada}</td>
                                            <td data-label="Término">{dataTerminoFormatada}</td>
                                            <td data-label="Nº PC">
                                                <span className={`pc-tag ${getPcTagClass(agendamento.pc_numero)}`}>
                                                    {agendamento.pc_numero}
                                                </span>
                                            </td>
                                            {/* Corrected the variable name here */}
                                            <td data-label="Agendado por">{agendamento.agendado_por}</td>
                                            <td data-label="Ação">
                                                <div className="action-buttons">
                                                    <button onClick={() => handleExtensao(agendamento.id)} className="extend-button" title="Estender agendamento">
                                                        Estender
                                                    </button>
                                                    <button onClick={() => handleCancelamento(agendamento.id)} className="cancel-button" title="Cancelar agendamento">
                                                        Cancelar
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                                </tbody>
                            </table>
                        </div>
                    )}

                    <h2 className="section-title" style={{ marginTop: '2rem' }}>
                        Agendamentos Finalizados
                    </h2>

                    {loading ? (
                        <p>Carregando agendamentos finalizados...</p>
                    ) : (
                        <div className="table-container">
                            <table className="agendamentos-table">
                                <thead>
                                <tr>
                                    <th>Início</th>
                                    <th>Término</th>
                                    <th>Nº PC</th>
                                    <th>Agendado por</th>
                                </tr>
                                </thead>
                                <tbody>
                                {agendamentosFinalizados.map((agendamento) => {
                                    const dataInicioFormatada = agendamento.data_inicio ? new Date(agendamento.data_inicio + 'T00:00:00').toLocaleDateString('pt-BR', {timeZone: 'UTC'}) : '';
                                    const dataTermino = calcularDataTermino(agendamento.data_inicio, agendamento.dias_necessarios);
                                    const dataTerminoFormatada = dataTermino.toLocaleDateString('pt-BR', {timeZone: 'UTC'});

                                    return (
                                        <tr key={agendamento.id}>
                                            <td data-label="Início">{dataInicioFormatada}</td>
                                            <td data-label="Término">{dataTerminoFormatada}</td>
                                            <td data-label="Nº PC">
                                                <span className={`pc-tag ${getPcTagClass(agendamento.pc_numero)}`}>
                                                    {agendamento.pc_numero}
                                                </span>
                                            </td>
                                            <td data-label="Agendado por">{agendamento.agendado_por}</td>
                                        </tr>
                                    );
                                })}
                                </tbody>
                            </table>
                        </div>
                    )}

                    <ErrorBoundary>
                        <GraficoUtilizacao />
                    </ErrorBoundary>
                </div>
            </div>
            <footer className="footer">
                <p>&copy; {currentYear} LSEE - Laboratório de Sistemas de Energia Elétrica. Todos os direitos reservados.</p>
            </footer>
        </main>
    );
}

// Error Boundary para capturar erros do gráfico
class ErrorBoundary extends React.Component<
    { children: React.ReactNode },
    { hasError: boolean; error: Error | null }
> {
    constructor(props: { children: React.ReactNode }) {
        super(props);
        this.state = { hasError: false, error: null };
    }

    static getDerivedStateFromError(error: Error) {
        return { hasError: true, error };
    }

    componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
        console.error('Erro capturado pelo Error Boundary:', error, errorInfo);
    }

    render() {
        if (this.state.hasError) {
            return (
                <div style={{
                    padding: '2rem',
                    margin: '2rem 0',
                    backgroundColor: '#fee2e2',
                    border: '1px solid #ef4444',
                    borderRadius: '8px',
                    color: '#991b1b'
                }}>
                    <h3>⚠️ Erro ao carregar gráfico de estatísticas</h3>
                    <p>O gráfico não pôde ser carregado, mas o resto do sistema continua funcionando normalmente.</p>
                    <details style={{ marginTop: '1rem' }}>
                        <summary style={{ cursor: 'pointer', fontWeight: 'bold' }}>Detalhes do erro</summary>
                        <pre style={{
                            marginTop: '0.5rem',
                            padding: '1rem',
                            backgroundColor: '#fef2f2',
                            overflow: 'auto',
                            fontSize: '0.875rem'
                        }}>
                            {this.state.error?.toString()}
                        </pre>
                    </details>
                </div>
            );
        }

        return this.props.children;
    }
}
