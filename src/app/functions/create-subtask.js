const axios = require('axios');

const BASE_URL = 'https://api.hubapi.com';
const SUBTASK_TO_TASK_ASSOCIATION_TYPE_ID = 1313; // "Links sub task to parent task"
const CATEGORIA_APONTAMENTO = 'apontamento_de_horas';

// Portal is single-timezone (America/Sao_Paulo, UTC-3, no DST since 2019) — fixed offset keeps
// the wall-clock time the user picked intact regardless of where the function actually runs.
const PORTAL_UTC_OFFSET = '-03:00';

function client() {
  return axios.create({
    baseURL: BASE_URL,
    headers: {
      Authorization: `Bearer ${process.env.PRIVATE_APP_ACCESS_TOKEN}`,
      'Content-Type': 'application/json',
    },
  });
}

function pad(n) {
  return String(n).padStart(2, '0');
}

function toIsoWithOffset(date, time) {
  return `${date.year}-${pad(date.month + 1)}-${pad(date.date)}T${pad(time.hours)}:${pad(time.minutes)}:00${PORTAL_UTC_OFFSET}`;
}

function validate(date, startTime, endTime) {
  if (!date || !startTime || !endTime) {
    return 'Data, horário de início e horário de fim são obrigatórios';
  }
  const startMinutes = startTime.hours * 60 + startTime.minutes;
  const endMinutes = endTime.hours * 60 + endTime.minutes;
  if (endMinutes <= startMinutes) {
    return 'O horário de fim precisa ser depois do horário de início';
  }
  if (startTime.hours < 8) {
    return 'O horário de início não pode ser antes das 08:00';
  }
  if (endTime.hours > 18 || (endTime.hours === 18 && endTime.minutes > 0)) {
    return 'O horário de fim não pode passar de 18:00';
  }
  return null;
}

exports.main = async (context) => {
  const { parameters } = context;
  const { parentTaskId, date, startTime, endTime, description, name } = parameters || {};

  if (!parentTaskId) {
    return { statusCode: 400, body: { success: false, error: 'parentTaskId é obrigatório' } };
  }

  const validationError = validate(date, startTime, endTime);
  if (validationError) {
    return { statusCode: 400, body: { success: false, error: validationError } };
  }

  const horaInicio = new Date(toIsoWithOffset(date, startTime)).toISOString();
  const horaFim = new Date(toIsoWithOffset(date, endTime)).toISOString();

  const hs = client();

  try {
    // The sub-task <-> parent-task association can only be set at creation time —
    // HubSpot rejects it if attempted as a separate association call afterwards.
    const { data: created } = await hs.post('/crm/v3/objects/tasks', {
      properties: {
        hs_task_subject: name && name.trim() ? name.trim() : `Sessão ${pad(date.date)}/${pad(date.month + 1)}/${date.year}`,
        hs_timestamp: horaInicio,
        hora_inicio: horaInicio,
        hora_fim: horaFim,
        hs_task_body: description || '',
        categoria_tarefa: CATEGORIA_APONTAMENTO,
      },
      associations: [
        {
          to: { id: String(parentTaskId) },
          types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: SUBTASK_TO_TASK_ASSOCIATION_TYPE_ID }],
        },
      ],
    });

    return {
      statusCode: 200,
      body: {
        success: true,
        subtask: {
          id: created.id,
          nome: created.properties.hs_task_subject || '',
          horaInicio: created.properties.hora_inicio,
          horaFim: created.properties.hora_fim,
          minutos: created.properties.minutos_gastos !== null && created.properties.minutos_gastos !== undefined
            ? Number(created.properties.minutos_gastos)
            : null,
          descricao: created.properties.hs_task_body || '',
        },
      },
    };
  } catch (err) {
    const { response } = err;
    return {
      statusCode: (response && response.status) || 500,
      body: { success: false, error: (response && response.data && response.data.message) || err.message },
    };
  }
};
