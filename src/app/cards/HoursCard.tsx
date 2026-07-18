import { useCallback, useEffect, useRef, useState } from 'react';
import {
  hubspot,
  Accordion,
  Alert,
  Box,
  Button,
  DateInput,
  EmptyState,
  ErrorState,
  Flex,
  Icon,
  Input,
  LoadingSpinner,
  Modal,
  ModalBody,
  ModalFooter,
  ProgressBar,
  Spacer,
  Statistics,
  StatisticsItem,
  StatusTag,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Text,
  TextArea,
  Tile,
  TimeInput,
} from '@hubspot/ui-extensions';
import { useCrmProperties } from '@hubspot/ui-extensions/crm';
import type {
  CrmContext,
  ExtensionPointApiActions,
  BaseDate,
  BaseTime,
} from '@hubspot/ui-extensions';

interface CrmExtensionProps {
  context: CrmContext;
  actions: ExtensionPointApiActions<'crm.record.tab'>;
}

hubspot.extend<'crm.record.tab'>(({ context, actions }: CrmExtensionProps) => (
  <HoursCard context={context} actions={actions} />
));

interface Subtask {
  id: string;
  nome: string;
  horaInicio: string | null;
  horaFim: string | null;
  minutos: number | null;
  descricao: string;
}

interface TaskItem {
  id: string;
  name: string;
  horasOrcadas: number | null;
  horasTotais: number;
  saldoHoras: number | null;
}

const TIMEZONE = 'America/Sao_Paulo';

function formatDate(iso: string | null): string {
  if (!iso) return '-';
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: TIMEZONE,
  }).format(new Date(iso));
}

function formatTime(iso: string | null): string {
  if (!iso) return '-';
  return new Intl.DateTimeFormat('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: TIMEZONE,
  }).format(new Date(iso));
}

function getErrorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

function isoToDateAndTime(iso: string | null): {
  date: BaseDate | null;
  time: BaseTime | null;
} {
  if (!iso) return { date: null, time: null };
  const parts = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: TIMEZONE,
  }).formatToParts(new Date(iso));
  const get = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value);
  return {
    date: { year: get('year'), month: get('month') - 1, date: get('day') },
    time: { hours: get('hour'), minutes: get('minute') },
  };
}

function formatDuration(hoursValue: number | null): string {
  if (
    hoursValue === null ||
    hoursValue === undefined ||
    Number.isNaN(hoursValue)
  )
    return '-';
  const totalMinutes = Math.round(hoursValue * 60);
  const sign = totalMinutes < 0 ? '-' : '';
  const abs = Math.abs(totalMinutes);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return m > 0
    ? `${sign}${h}h ${String(m).padStart(2, '0')}min`
    : `${sign}${h}h`;
}

function progressVariant(
  value: number,
  max: number,
): 'success' | 'warning' | 'danger' {
  if (max <= 0) return 'success';
  const pct = value / max;
  if (pct >= 1) return 'danger';
  if (pct >= 0.8) return 'warning';
  return 'success';
}

function statusLabel(variant: 'success' | 'warning' | 'danger'): string {
  if (variant === 'danger') return 'Estourado';
  if (variant === 'warning') return 'Atenção';
  return 'No prazo';
}

const HoursCard = ({ context, actions }: CrmExtensionProps) => {
  const { objectId, objectTypeId } = context.crm;
  const { properties: crmProperties, refetch: refetchTotal } = useCrmProperties(
    ['horas_totais_consumidas'],
  );

  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchTasks = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await hubspot.serverless<{
        body: { success: boolean; tasks?: TaskItem[]; error?: string };
      }>('app_function_get_project_hours', {
        parameters: { objectTypeId, objectId },
      });
      if (result.body.success) {
        setTasks(result.body.tasks || []);
      } else {
        setError(result.body.error || 'Erro ao carregar demandas');
      }
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'Erro ao carregar demandas'));
    } finally {
      setLoading(false);
    }
  }, [objectId, objectTypeId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data load on mount
    fetchTasks();
  }, [fetchTasks]);

  // Bumped on every change (manual refresh, create/edit/delete) so open accordions know to
  // re-fetch their own session list — see TaskAccordion's lazy-load effect below.
  const [refreshToken, setRefreshToken] = useState(0);

  const handleChanged = useCallback(() => {
    fetchTasks();
    refetchTotal();
    setRefreshToken((t) => t + 1);
  }, [fetchTasks, refetchTotal]);

  if (loading) {
    return (
      <Flex justify="center" align="center">
        <LoadingSpinner label="Carregando apontamento de horas..." />
      </Flex>
    );
  }

  if (error) {
    return (
      <ErrorState title="Não foi possível carregar o apontamento de horas">
        <Text>{error}</Text>
        <Button onClick={fetchTasks}>Tentar novamente</Button>
      </ErrorState>
    );
  }

  const totalConsumido = crmProperties.horas_totais_consumidas
    ? Number(crmProperties.horas_totais_consumidas)
    : 0;
  const totalOrcado = tasks.reduce(
    (sum, t) => (t.horasOrcadas !== null ? sum + t.horasOrcadas : sum),
    0,
  );
  const temOrcamento = tasks.some((t) => t.horasOrcadas !== null);

  const overallVariant = progressVariant(totalConsumido, totalOrcado);

  return (
    <Box>
      <Flex justify="end">
        <Button variant="transparent" size="xs" onClick={handleChanged}>
          <Flex gap="xs" align="center">
            <Icon name="refresh" />
            <Text>Atualizar</Text>
          </Flex>
        </Button>
      </Flex>
      <Tile>
        <Flex justify="between" align="center" wrap>
          <Statistics>
            <StatisticsItem
              label="Horas consumidas"
              number={formatDuration(totalConsumido)}
            />
            {temOrcamento && (
              <StatisticsItem
                label="Horas orçadas"
                number={formatDuration(totalOrcado)}
              />
            )}
          </Statistics>
          {temOrcamento && (
            <StatusTag variant={overallVariant}>
              {statusLabel(overallVariant)}
            </StatusTag>
          )}
        </Flex>
        {temOrcamento && (
          <>
            <Spacer size="extra-small" />
            <ProgressBar
              value={Math.min(totalConsumido, totalOrcado)}
              maxValue={totalOrcado || 1}
              showPercentage
              variant={overallVariant}
              valueDescription={`${formatDuration(totalConsumido)} de ${formatDuration(totalOrcado)} orçadas`}
            />
          </>
        )}
      </Tile>
      <Spacer size="small" />
      {tasks.length === 0 ? (
        <EmptyState title="Nenhuma demanda associada" layout="vertical">
          <Text>
            Crie uma Task associada a este registro para começar a apontar
            horas.
          </Text>
        </EmptyState>
      ) : (
        tasks.map((task) => (
          <TaskAccordion
            key={task.id}
            task={task}
            actions={actions}
            onChanged={handleChanged}
            refreshToken={refreshToken}
          />
        ))
      )}
    </Box>
  );
};

interface TaskAccordionProps {
  task: TaskItem;
  actions: ExtensionPointApiActions<'crm.record.tab'>;
  onChanged: () => void;
  refreshToken: number;
}

const TaskAccordion = ({
  task,
  actions,
  onChanged,
  refreshToken,
}: TaskAccordionProps) => {
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [subtasks, setSubtasks] = useState<Subtask[] | null>(null);
  const [subtasksError, setSubtasksError] = useState<string | null>(null);
  const [subtasksLoading, setSubtasksLoading] = useState(false);
  const hasBudget = task.horasOrcadas !== null && task.horasOrcadas > 0;
  const variant = hasBudget
    ? progressVariant(task.horasTotais, task.horasOrcadas as number)
    : null;

  const loadSubtasks = useCallback(async () => {
    setSubtasksLoading(true);
    setSubtasksError(null);
    try {
      const result = await hubspot.serverless<{
        body: { success: boolean; subtasks?: Subtask[]; error?: string };
      }>('app_function_get_task_sessions', { parameters: { taskId: task.id } });
      if (result.body.success) {
        setSubtasks(result.body.subtasks || []);
      } else {
        setSubtasksError(result.body.error || 'Erro ao carregar sessões');
      }
    } catch (err: unknown) {
      setSubtasksError(getErrorMessage(err, 'Erro ao carregar sessões'));
    } finally {
      setSubtasksLoading(false);
    }
  }, [task.id]);

  // Tracks which refreshToken the cached `subtasks` reflect, so reopening the same
  // Demanda without anything having changed reuses the cache instead of refetching.
  const loadedForTokenRef = useRef<number | null>(null);

  useEffect(() => {
    if (!open) return;
    if (loadedForTokenRef.current === refreshToken) return;
    loadedForTokenRef.current = refreshToken;
    loadSubtasks();
  }, [open, refreshToken, loadSubtasks]);

  const handleDelete = async (subtaskId: string) => {
    setDeletingId(subtaskId);
    try {
      const result = await hubspot.serverless<{
        body: { success: boolean; error?: string };
      }>('app_function_delete_subtask', { parameters: { subtaskId } });
      actions.closeOverlay(`delete-session-${subtaskId}`);
      if (result.body.success) {
        actions.addAlert({
          type: 'success',
          title: 'Sessão excluída',
          message: '',
        });
        onChanged();
      } else {
        actions.addAlert({
          type: 'danger',
          title: 'Erro ao excluir sessão',
          message: result.body.error || 'Erro desconhecido',
        });
      }
    } catch (err: unknown) {
      actions.closeOverlay(`delete-session-${subtaskId}`);
      actions.addAlert({
        type: 'danger',
        title: 'Erro ao excluir sessão',
        message: getErrorMessage(err, 'Erro desconhecido'),
      });
    } finally {
      setDeletingId(null);
    }
  };

  const accordionTitle = hasBudget
    ? `${task.name} · ${formatDuration(task.horasTotais)} de ${formatDuration(task.horasOrcadas)} · ${statusLabel(variant as 'success' | 'warning' | 'danger')}`
    : `${task.name} · ${formatDuration(task.horasTotais)}`;

  return (
    <Accordion
      title={accordionTitle}
      open={open}
      onClick={() => setOpen((o) => !o)}
    >
      {hasBudget && variant && (
        <>
          <ProgressBar
            value={Math.min(task.horasTotais, task.horasOrcadas as number)}
            maxValue={task.horasOrcadas as number}
            variant={variant}
          />
          <Spacer size="small" />
        </>
      )}
      {subtasksLoading ? (
        <Flex justify="center" align="center">
          <LoadingSpinner label="Carregando sessões..." />
        </Flex>
      ) : subtasksError ? (
        <Alert
          title="Não foi possível carregar as sessões desta demanda"
          variant="danger"
        >
          <Text>{subtasksError}</Text>
        </Alert>
      ) : !subtasks || subtasks.length === 0 ? (
        <Text>Nenhuma sessão registrada ainda.</Text>
      ) : (
        <Table bordered density="condensed">
          <TableHead>
            <TableRow>
              <TableHeader>Nome</TableHeader>
              <TableHeader>Data</TableHeader>
              <TableHeader>Início</TableHeader>
              <TableHeader>Fim</TableHeader>
              <TableHeader>Duração</TableHeader>
              <TableHeader width={220}>Descrição</TableHeader>
              <TableHeader> </TableHeader>
            </TableRow>
          </TableHead>
          <TableBody>
            {subtasks.map((sub) => (
              <TableRow key={sub.id}>
                <TableCell>{sub.nome || '-'}</TableCell>
                <TableCell>{formatDate(sub.horaInicio)}</TableCell>
                <TableCell>{formatTime(sub.horaInicio)}</TableCell>
                <TableCell>{formatTime(sub.horaFim)}</TableCell>
                <TableCell>
                  {sub.minutos !== null
                    ? formatDuration(sub.minutos / 60)
                    : '-'}
                </TableCell>
                <TableCell>
                  <Text truncate={{ maxWidth: 200 }}>
                    {sub.descricao || '-'}
                  </Text>
                </TableCell>
                <TableCell>
                  <Flex gap="xs">
                    <Button
                      variant="transparent"
                      size="xs"
                      overlay={
                        <SessionModal
                          taskId={task.id}
                          actions={actions}
                          onSaved={onChanged}
                          subtask={sub}
                        />
                      }
                    >
                      <Icon name="edit" />
                    </Button>
                    <Button
                      variant="transparent"
                      size="xs"
                      disabled={deletingId === sub.id}
                      overlay={
                        <Modal
                          id={`delete-session-${sub.id}`}
                          title="Excluir sessão"
                          variant="danger"
                        >
                          <ModalBody>
                            <Text>
                              Excluir a sessão de {formatDate(sub.horaInicio)} (
                              {formatTime(sub.horaInicio)}–
                              {formatTime(sub.horaFim)})? Essa ação não pode ser
                              desfeita.
                            </Text>
                          </ModalBody>
                          <ModalFooter>
                            <Button
                              variant="secondary"
                              onClick={() =>
                                actions.closeOverlay(`delete-session-${sub.id}`)
                              }
                            >
                              Cancelar
                            </Button>
                            <Button
                              variant="destructive"
                              onClick={() => handleDelete(sub.id)}
                            >
                              Excluir
                            </Button>
                          </ModalFooter>
                        </Modal>
                      }
                    >
                      <Icon name="delete" />
                    </Button>
                  </Flex>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <Spacer size="small" />
      <Button
        variant="secondary"
        size="sm"
        overlay={
          <SessionModal
            taskId={task.id}
            actions={actions}
            onSaved={onChanged}
          />
        }
      >
        + Adicionar sessão
      </Button>
    </Accordion>
  );
};

interface SessionModalProps {
  taskId: string;
  actions: ExtensionPointApiActions<'crm.record.tab'>;
  onSaved: () => void;
  subtask?: Subtask;
}

const SessionModal = ({
  taskId,
  actions,
  onSaved,
  subtask,
}: SessionModalProps) => {
  const isEdit = Boolean(subtask);
  const modalId = isEdit
    ? `edit-session-${subtask?.id}`
    : `add-session-${taskId}`;
  const initialStart = isoToDateAndTime(subtask?.horaInicio ?? null);
  const initialEnd = isoToDateAndTime(subtask?.horaFim ?? null);

  const [name, setName] = useState(subtask?.nome ?? '');
  const [date, setDate] = useState<BaseDate | null>(initialStart.date);
  const [startTime, setStartTime] = useState<BaseTime | null>(
    initialStart.time,
  );
  const [endTime, setEndTime] = useState<BaseTime | null>(initialEnd.time);
  const [description, setDescription] = useState(subtask?.descricao ?? '');
  const [submitting, setSubmitting] = useState(false);

  const validationMessage = (() => {
    if (!date || !startTime || !endTime) return null;
    const startMinutes = startTime.hours * 60 + startTime.minutes;
    const endMinutes = endTime.hours * 60 + endTime.minutes;
    if (endMinutes <= startMinutes)
      return 'O horário de fim precisa ser depois do horário de início.';
    if (startTime.hours < 8)
      return 'O horário de início não pode ser antes das 08:00.';
    if (endTime.hours > 18 || (endTime.hours === 18 && endTime.minutes > 0)) {
      return 'O horário de fim não pode passar de 18:00.';
    }
    return null;
  })();

  const canSubmit = Boolean(
    date && startTime && endTime && !validationMessage && !submitting,
  );

  const resetForm = () => {
    setName('');
    setDate(null);
    setStartTime(null);
    setEndTime(null);
    setDescription('');
  };

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    try {
      const result = await hubspot.serverless<{
        body: { success: boolean; error?: string };
      }>(
        isEdit ? 'app_function_update_subtask' : 'app_function_create_subtask',
        {
          parameters: {
            ...(isEdit
              ? { subtaskId: subtask?.id ?? null }
              : { parentTaskId: taskId }),
            name,
            date: date
              ? { year: date.year, month: date.month, date: date.date }
              : null,
            startTime: startTime
              ? { hours: startTime.hours, minutes: startTime.minutes }
              : null,
            endTime: endTime
              ? { hours: endTime.hours, minutes: endTime.minutes }
              : null,
            description,
          },
        },
      );
      if (result.body.success) {
        actions.addAlert({
          type: 'success',
          title: isEdit ? 'Sessão atualizada' : 'Sessão adicionada',
          message: '',
        });
        actions.closeOverlay(modalId);
        if (!isEdit) resetForm();
        onSaved();
      } else {
        actions.addAlert({
          type: 'danger',
          title: isEdit
            ? 'Erro ao atualizar sessão'
            : 'Erro ao adicionar sessão',
          message: result.body.error || 'Erro desconhecido',
        });
      }
    } catch (err: unknown) {
      actions.addAlert({
        type: 'danger',
        title: isEdit ? 'Erro ao atualizar sessão' : 'Erro ao adicionar sessão',
        message: getErrorMessage(err, 'Erro desconhecido'),
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      id={modalId}
      title={isEdit ? 'Editar sessão' : 'Adicionar sessão'}
      width="md"
    >
      <ModalBody>
        <Flex direction="column" gap="sm">
          <Input
            label="Nome da sessão"
            name="name"
            value={name}
            onChange={setName}
            placeholder="Ex: Reunião de alinhamento, Desenvolvimento da API"
          />
          <DateInput
            label="Dia"
            name="date"
            value={date ?? undefined}
            onChange={setDate}
          />
          <Flex direction="row" gap="sm">
            <TimeInput
              label="Início"
              name="startTime"
              value={startTime ?? undefined}
              onChange={setStartTime}
              interval={5}
              min={{ hours: 8, minutes: 0 }}
              max={{ hours: 18, minutes: 0 }}
            />
            <TimeInput
              label="Fim"
              name="endTime"
              value={endTime ?? undefined}
              onChange={setEndTime}
              interval={5}
              min={{ hours: 8, minutes: 0 }}
              max={{ hours: 18, minutes: 0 }}
            />
          </Flex>
          <TextArea
            label="Descrição"
            name="description"
            value={description}
            onChange={setDescription}
            placeholder="O que foi feito nessa sessão"
          />
          {validationMessage && (
            <Alert title="Não é possível salvar" variant="danger">
              <Text>{validationMessage}</Text>
            </Alert>
          )}
        </Flex>
      </ModalBody>
      <ModalFooter>
        <Button
          variant="secondary"
          onClick={() => actions.closeOverlay(modalId)}
        >
          Cancelar
        </Button>
        <Button variant="primary" disabled={!canSubmit} onClick={handleSubmit}>
          {submitting ? 'Salvando...' : isEdit ? 'Salvar alterações' : 'Salvar'}
        </Button>
      </ModalFooter>
    </Modal>
  );
};
