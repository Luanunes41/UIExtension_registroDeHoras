const axios = require('axios');

const BASE_URL = 'https://api.hubapi.com';
const TASK_TO_SUBTASK_ASSOCIATION_TYPE_ID = 1312; // "Links parent task to sub task"

function client() {
  return axios.create({
    baseURL: BASE_URL,
    headers: {
      Authorization: `Bearer ${process.env.PRIVATE_APP_ACCESS_TOKEN}`,
      'Content-Type': 'application/json',
    },
  });
}

const SUBTASK_PROPERTIES = ['hs_task_subject', 'hora_inicio', 'hora_fim', 'minutos_gastos', 'hs_task_body'];

async function fetchAssociatedTaskIds(hs, objectTypeId, objectId, expectedAssociationTypeId) {
  const { data } = await hs.get(`/crm/v4/objects/${objectTypeId}/${objectId}/associations/tasks`);
  return (data.results || [])
    .filter((r) => (r.associationTypes || []).some((t) => t.typeId === expectedAssociationTypeId))
    .map((r) => r.toObjectId);
}

async function batchReadTasks(hs, ids, properties) {
  if (ids.length === 0) return [];
  const { data } = await hs.post('/crm/v3/objects/tasks/batch/read', {
    properties,
    inputs: ids.map((id) => ({ id: String(id) })),
  });
  return data.results || [];
}

exports.main = async (context) => {
  const { parameters } = context;
  const { taskId } = parameters || {};

  if (!taskId) {
    return { statusCode: 400, body: { success: false, error: 'taskId é obrigatório' } };
  }

  const hs = client();

  try {
    const subtaskIds = await fetchAssociatedTaskIds(hs, '0-27', taskId, TASK_TO_SUBTASK_ASSOCIATION_TYPE_ID);
    const records = await batchReadTasks(hs, subtaskIds, SUBTASK_PROPERTIES);
    const subtasks = records
      .map((r) => ({
        id: r.id,
        nome: r.properties.hs_task_subject || '',
        horaInicio: r.properties.hora_inicio || null,
        horaFim: r.properties.hora_fim || null,
        minutos: r.properties.minutos_gastos !== null && r.properties.minutos_gastos !== undefined
          ? Number(r.properties.minutos_gastos)
          : null,
        descricao: r.properties.hs_task_body || '',
      }))
      .sort((a, b) => (a.horaInicio || '').localeCompare(b.horaInicio || ''));

    return { statusCode: 200, body: { success: true, subtasks } };
  } catch (err) {
    const { response } = err;
    return {
      statusCode: (response && response.status) || 500,
      body: { success: false, error: (response && response.data && response.data.message) || err.message },
    };
  }
};
