
(() => {
  const cfg = window.BARBER_CONFIG || {};
  const $ = (id) => document.getElementById(id);
  const client = window.supabase?.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);

  const todayLocal = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  };

  const setMessage = (el, msg, kind='') => {
    if (!el) return;
    el.textContent = msg || '';
    el.className = `message ${kind}`.trim();
  };

  const readableError = (err) =>
    (err?.message || 'Ocurrió un problema. Intenta de nuevo.').replace(/^.*?: /,'');

  const money = (amount) =>
    new Intl.NumberFormat('es-MX', {
      style: 'currency',
      currency: 'MXN',
      maximumFractionDigits: 0
    }).format(Number(amount) || 0);

  const formatDate = (date) => {
    if (!date) return '';
    const [year, month, day] = date.split('-');
    return `${day}/${month}/${year}`;
  };

  let selectedTime = null;
  let realtimeChannel = null;
  let historyCache = [];

  $('year').textContent = new Date().getFullYear();
  $('appointment-date').min = todayLocal();
  $('appointment-date').value = todayLocal();
  $('admin-date').value = todayLocal();
  $('block-date').min = todayLocal();
  $('block-date').value = todayLocal();

  // FECHAS INICIALES DEL HISTORIAL
  const firstDayOfMonth = `${todayLocal().slice(0,7)}-01`;
  if ($('history-start')) $('history-start').value = firstDayOfMonth;
  if ($('history-end')) $('history-end').value = todayLocal();

  if (!client) {
    setMessage($('booking-message'), 'Falta configurar la conexión con Supabase. Revisa config.js.', 'error');
    $('book-button').disabled = true;
    return;
  }

  // SERVICIO Y PRECIO
  const service = $('service');

  function calculateTotal() {
    let total = 100;
    if ($('beard-addon').checked) total += 40;
    if ($('eyebrows-addon').checked) total += 25;
    $('total-preview').textContent = money(total);
    return total;
  }

  $('beard-addon').addEventListener('change', calculateTotal);
  $('eyebrows-addon').addEventListener('change', calculateTotal);
  calculateTotal();

  service.addEventListener('change', () => {
    const home = service.value === 'Corte a domicilio';
    $('address-wrap').classList.toggle('hidden', !home);
    $('address').required = home;
  });

  // HORARIOS DISPONIBLES
  async function loadSlots() {
    const date = $('appointment-date').value;
    selectedTime = null;
    $('selected-time').value = '';

    const container = $('slots');
    container.innerHTML = '<p class="muted">Consultando disponibilidad…</p>';

    if (!date) {
      container.innerHTML = '<p class="muted">Selecciona una fecha.</p>';
      return;
    }

    const { data, error } = await client.rpc('available_slots', { p_date: date });

    if (error) {
      container.innerHTML = '<p class="muted">No se pudo consultar la disponibilidad. Intenta más tarde.</p>';
      console.error(error);
      return;
    }

    if (!data?.length) {
      container.innerHTML = '<p class="muted">No hay horarios disponibles para este día. Prueba con otra fecha.</p>';
      return;
    }

    container.innerHTML = '';

    data.forEach(row => {
      const time = String(row.slot_time).slice(0,5);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'slot-button';
      btn.textContent = time;

      btn.addEventListener('click', () => {
        container.querySelectorAll('.slot-button').forEach(b => b.classList.remove('selected'));
        btn.classList.add('selected');
        selectedTime = time;
        $('selected-time').value = time;
      });

      container.appendChild(btn);
    });
  }

  $('appointment-date').addEventListener('change', loadSlots);
  loadSlots();

  // REGISTRAR RESERVACIÓN
  $('booking-form').addEventListener('submit', async (event) => {
    event.preventDefault();

    const msg = $('booking-message');

    if (!selectedTime) {
      setMessage(msg, 'Primero selecciona uno de los horarios disponibles.', 'error');
      return;
    }

    const button = $('book-button');
    button.disabled = true;
    button.textContent = 'Procesando…';

    const payload = {
      p_customer_name: $('customer-name').value.trim(),
      p_phone: $('phone').value.trim(),
      p_service: service.value,
      p_appointment_date: $('appointment-date').value,
      p_start_time: selectedTime,
      p_address: service.value === 'Corte a domicilio' ? $('address').value.trim() : null,
      p_beard_addon: $('beard-addon').checked,
      p_eyebrows_addon: $('eyebrows-addon').checked
    };

    const total = calculateTotal();

    const { data, error } = await client.rpc('create_booking_v2', payload);

    button.disabled = false;
    button.innerHTML = 'Confirmar reservación <span>→</span>';

    if (error) {
      setMessage(msg, readableError(error), 'error');
      await loadSlots();
      return;
    }

    const confirmation = data?.[0]?.confirmation || 'Reservación recibida';
    const id = data?.[0]?.booking_id;
    const folio = id ? id.slice(0,8).toUpperCase() : 'Sin folio';

    const extras = [];
    if (payload.p_beard_addon) extras.push('Perfilado de barba (+$40)');
    if (payload.p_eyebrows_addon) extras.push('Perfilado de cejas (+$25)');

    setMessage(
      msg,
      `${confirmation}. Tu cita quedó registrada para el ${payload.p_appointment_date} a las ${selectedTime}. Total: ${money(total)}. Folio: ${folio}. Guarda esta información.`,
      'success'
    );

    // CONFIRMACIÓN POR WHATSAPP
    const whatsappMessage = [
      'Hola, The Barber Alex.',
      'Acabo de realizar una reservación.',
      '',
      `Nombre: ${payload.p_customer_name}`,
      `Teléfono: ${payload.p_phone}`,
      `Servicio: ${payload.p_service}`,
      ...(extras.length ? [`Servicios adicionales: ${extras.join(', ')}`] : ['Servicios adicionales: Ninguno']),
      `Fecha: ${payload.p_appointment_date}`,
      `Hora: ${selectedTime}`,
      `Total: ${money(total)}`,
      `Folio: ${folio}`,
      ...(payload.p_address ? [`Dirección: ${payload.p_address}`] : []),
      '',
      '¡Gracias!'
    ].join('\n');

    const whatsappLink = document.createElement('a');
    whatsappLink.href = `https://wa.me/529511212559?text=${encodeURIComponent(whatsappMessage)}`;
    whatsappLink.target = '_blank';
    whatsappLink.rel = 'noopener noreferrer';
    whatsappLink.textContent = 'Confirmar por WhatsApp';

    whatsappLink.style.display = 'inline-block';
    whatsappLink.style.marginTop = '14px';
    whatsappLink.style.padding = '13px 20px';
    whatsappLink.style.background = '#D4AF37';
    whatsappLink.style.color = '#171717';
    whatsappLink.style.borderRadius = '9px';
    whatsappLink.style.fontWeight = 'bold';
    whatsappLink.style.textDecoration = 'none';

    msg.appendChild(whatsappLink);

    $('booking-form').reset();
    $('appointment-date').value = payload.p_appointment_date;
    $('address-wrap').classList.add('hidden');
    $('address').required = false;
    calculateTotal();

    await loadSlots();
  });

  // PANEL DE ADMINISTRACIÓN
  const modal = $('admin-modal');

  $('admin-open').addEventListener('click', async () => {
    modal.classList.remove('hidden');
    const { data: { session } } = await client.auth.getSession();
    if (session) await enterDashboard();
  });

  $('admin-close').addEventListener('click', closeAdmin);
  modal.addEventListener('click', e => {
    if (e.target === modal) closeAdmin();
  });

  function closeAdmin() {
    modal.classList.add('hidden');
  }

  function showLogin() {
    $('login-panel').classList.remove('hidden');
    $('dashboard').classList.add('hidden');
  }

  async function enterDashboard() {
    const { data, error } = await client.rpc('is_admin');

    if (error || data !== true) {
      await client.auth.signOut();
      showLogin();
      setMessage(
        $('login-message'),
        'Esta cuenta no tiene permisos de administrador. Revisa que su usuario esté registrado en admin_users.',
        'error'
      );
      return;
    }

    $('login-panel').classList.add('hidden');
    $('dashboard').classList.remove('hidden');
    await refreshAdmin();
    await loadHistory();
    await loadEarningsReport();
    subscribeRealtime();
  }

  $('login-form').addEventListener('submit', async e => {
    e.preventDefault();
    setMessage($('login-message'), 'Verificando acceso…');

    const { error } = await client.auth.signInWithPassword({
      email: $('admin-email').value.trim(),
      password: $('admin-password').value
    });

    if (error) {
      setMessage($('login-message'), readableError(error), 'error');
      return;
    }

    await enterDashboard();
  });

  $('logout-button').addEventListener('click', async () => {
    if (realtimeChannel) await client.removeChannel(realtimeChannel);
    realtimeChannel = null;
    await client.auth.signOut();
    showLogin();
    setMessage($('login-message'), 'Sesión cerrada.', 'success');
  });

  $('admin-date').addEventListener('change', async () => {
    await refreshAdmin();
    await loadEarningsReport();
  });

  $('refresh-button').addEventListener('click', refreshAdmin);

  // RESUMEN Y LISTA DE CITAS
  async function refreshAdmin() {
    const date = $('admin-date').value;
    setMessage($('admin-message'), 'Actualizando…');

    const { data, error } = await client
      .from('bookings')
      .select('id,customer_name,phone,service,appointment_date,start_time,duration_minutes,address,status,beard_addon,eyebrows_addon,total_price')
      .eq('appointment_date', date)
      .order('start_time');

    if (error) {
      setMessage($('admin-message'), readableError(error), 'error');
      return;
    }

    const bookings = data || [];

    const reserved = bookings.filter(b => b.status === 'reservada').length;
    const attended = bookings.filter(b => b.status === 'atendida').length;
    const income = bookings
      .filter(b => b.status === 'atendida')
      .reduce((sum, b) => sum + Number(b.total_price || 0), 0);

    $('summary-total').textContent = bookings.length;
    $('summary-income').textContent = money(income);
    $('summary-reserved').textContent = reserved;
    $('summary-attended').textContent = attended;

    setMessage($('admin-message'), `${bookings.length} cita(s) para esta fecha.`, 'success');

    const list = $('booking-list');
    list.innerHTML = '';

    if (!bookings.length) {
      list.innerHTML = '<p class="muted">No hay citas registradas para esta fecha.</p>';
    }

    bookings.forEach(b => {
      const item = document.createElement('article');
      item.className = 'booking-item';

      const details = document.createElement('div');

      const title = document.createElement('strong');
      title.textContent = `${String(b.start_time).slice(0,5)} · ${b.customer_name}`;

      const extras = [];
      if (b.beard_addon) extras.push('Perfilado de barba');
      if (b.eyebrows_addon) extras.push('Perfilado de cejas');

      const info = document.createElement('small');
      info.textContent = [
        b.service,
        b.phone,
        ...extras,
        b.address,
        `Total: ${money(b.total_price)}`
      ].filter(Boolean).join(' · ');

      const status = document.createElement('small');
      status.className = 'status';

      if (b.status === 'reservada') {
        status.textContent = 'Reservada';
      } else if (b.status === 'atendida') {
        status.textContent = 'Atendida';
      } else {
        status.textContent = 'Cancelada';
      }

      details.append(title, info, status);
      item.append(details);

      if (b.status === 'reservada') {
        const actions = document.createElement('div');
        actions.className = 'booking-actions';

        const attend = document.createElement('button');
        attend.type = 'button';
        attend.className = 'attend';
        attend.textContent = 'Marcar atendida';
        attend.addEventListener('click', () => markAttended(b.id));

        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'cancel';
        cancel.textContent = 'Cancelar cita';
        cancel.addEventListener('click', () => cancelBooking(b.id));

        actions.append(attend, cancel);
        item.append(actions);
      }

      list.append(item);
    });

    await loadBlocked();
  }

  // MARCAR CITA COMO ATENDIDA
  async function markAttended(id) {
    if (!confirm('¿Confirmas que esta cita ya fue atendida? Se sumará al ingreso del día.')) return;

    const { error } = await client
      .from('bookings')
      .update({ status: 'atendida' })
      .eq('id', id)
      .eq('status', 'reservada');

    if (error) {
      setMessage($('admin-message'), readableError(error), 'error');
      return;
    }

    setMessage($('admin-message'), 'Cita marcada como atendida.', 'success');
    await refreshAdmin();
    await loadHistory();
    await loadEarningsReport();
  }

  // CANCELAR CITA
  async function cancelBooking(id) {
    if (!confirm('¿Deseas cancelar esta cita? El horario volverá a estar disponible.')) return;

    const { error } = await client
      .from('bookings')
      .update({ status: 'cancelada' })
      .eq('id', id)
      .eq('status', 'reservada');

    if (error) {
      setMessage($('admin-message'), readableError(error), 'error');
      return;
    }

    setMessage($('admin-message'), 'Cita cancelada.', 'success');
    await refreshAdmin();
    await loadSlots();
    await loadHistory();
    await loadEarningsReport();
  }

  // HISTORIAL DE CITAS
  async function loadHistory() {
    const start = $('history-start')?.value || '';
    const end = $('history-end')?.value || '';
    const status = $('history-status')?.value || 'all';

    const message = $('history-message');
    const list = $('history-list');

    if (!message || !list) return;

    if (start && end && start > end) {
      historyCache = [];
      renderHistory();
      setMessage(message, 'La fecha inicial no puede ser posterior a la fecha final.', 'error');
      return;
    }

    setMessage(message, 'Consultando historial…');
    list.innerHTML = '<p class="muted">Cargando citas…</p>';

    let query = client
      .from('bookings')
      .select('id,customer_name,phone,service,appointment_date,start_time,address,status,beard_addon,eyebrows_addon,total_price')
      .order('appointment_date', { ascending: false })
      .order('start_time', { ascending: false })
      .limit(500);

    if (start) query = query.gte('appointment_date', start);
    if (end) query = query.lte('appointment_date', end);
    if (status !== 'all') query = query.eq('status', status);

    const { data, error } = await query;

    if (error) {
      historyCache = [];
      list.innerHTML = '';
      setMessage(message, `No se pudo cargar el historial: ${readableError(error)}`, 'error');
      return;
    }

    historyCache = data || [];
    renderHistory();

    setMessage(
      message,
      `${historyCache.length} cita(s) encontradas${historyCache.length === 500 ? '. Se muestran hasta 500 registros.' : '.'}`,
      'success'
    );
  }

  // MOSTRAR LAS CITAS DEL HISTORIAL
  function renderHistory() {
    const list = $('history-list');
    if (!list) return;

    list.innerHTML = '';

    if (!historyCache.length) {
      const empty = document.createElement('p');
      empty.className = 'muted';
      empty.textContent = 'No hay citas para los filtros seleccionados.';
      list.append(empty);
      return;
    }

    historyCache.forEach(b => {
      const item = document.createElement('article');
      item.className = 'booking-item';

      const details = document.createElement('div');

      const title = document.createElement('strong');
      title.textContent = `${formatDate(b.appointment_date)} · ${String(b.start_time).slice(0,5)} · ${b.customer_name || 'Sin nombre'}`;

      const extras = [];
      if (b.beard_addon) extras.push('Perfilado de barba (+$40)');
      if (b.eyebrows_addon) extras.push('Perfilado de cejas (+$25)');

      const info = document.createElement('small');
      info.textContent = [
        b.service,
        b.phone,
        ...extras,
        b.address,
        `Total: ${money(b.total_price)}`
      ].filter(Boolean).join(' · ');

      const status = document.createElement('small');
      status.className = 'status';

      if (b.status === 'reservada') {
        status.textContent = 'Reservada';
      } else if (b.status === 'atendida') {
        status.textContent = 'Atendida';
      } else {
        status.textContent = 'Cancelada';
      }

      details.append(title, info, status);
      item.append(details);
      list.append(item);
    });
  }

  $('history-start')?.addEventListener('change', loadHistory);
  $('history-end')?.addEventListener('change', loadHistory);
  $('history-status')?.addEventListener('change', loadHistory);
  $('history-button')?.addEventListener('click', loadHistory);

  // ==========================================
  // REPORTE DE GANANCIAS SEMANAL Y MENSUAL
  // ==========================================

  function changeDate(dateString, days) {
    const [year, month, day] = dateString.split('-').map(Number);
    const date = new Date(year, month - 1, day);
    date.setDate(date.getDate() + days);

    return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
  }

  function getMonday(dateString) {
    const [year, month, day] = dateString.split('-').map(Number);
    const date = new Date(year, month - 1, day);
    const weekday = date.getDay();
    const difference = weekday === 0 ? -6 : 1 - weekday;

    date.setDate(date.getDate() + difference);

    return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
  }

  // CALCULAR INGRESOS POR SERVICIO Y ADICIONALES
  function calculateServices(bookings) {
    const result = {
      'Corte clásico': { count: 0, income: 0 },
      'Corte degradado': { count: 0, income: 0 },
      'Corte a domicilio': { count: 0, income: 0 },
      'Perfilado de barba': { count: 0, income: 0 },
      'Perfilado de cejas': { count: 0, income: 0 }
    };

    bookings.forEach(b => {
      const total = Number(b.total_price || 0);
      const beard = b.beard_addon ? 40 : 0;
      const eyebrows = b.eyebrows_addon ? 25 : 0;

      // SEPARAR EL PRECIO DEL CORTE DE LOS ADICIONALES
      const haircutIncome = Math.max(0, total - beard - eyebrows);

      let serviceName = b.service || 'Corte clásico';

      if (!result[serviceName]) {
        serviceName = 'Corte clásico';
      }

      result[serviceName].count++;
      result[serviceName].income += haircutIncome;

      if (b.beard_addon) {
        result['Perfilado de barba'].count++;
        result['Perfilado de barba'].income += beard;
      }

      if (b.eyebrows_addon) {
        result['Perfilado de cejas'].count++;
        result['Perfilado de cejas'].income += eyebrows;
      }
    });

    return result;
  }

  // MOSTRAR EL DESGLOSE DE SERVICIOS
  function renderServicesReport(containerId, bookings) {
    const container = $(containerId);
    if (!container) return;

    const services = calculateServices(bookings);
    const totalIncome = bookings.reduce(
      (sum, b) => sum + Number(b.total_price || 0),
      0
    );

    container.innerHTML = '';

    Object.entries(services).forEach(([name, values]) => {
      const item = document.createElement('article');
      item.className = 'booking-item';

      const details = document.createElement('div');

      const title = document.createElement('strong');
      title.textContent = name;

      const info = document.createElement('small');
      info.textContent = `${values.count} servicio(s) realizado(s)`;

      const amount = document.createElement('strong');
      amount.textContent = money(values.income);
      amount.style.color = 'var(--gold2)';
      amount.style.display = 'block';
      amount.style.marginTop = '6px';

      details.append(title, info, amount);
      item.append(details);
      container.append(item);
    });

    // TOTAL GENERAL DEL PERIODO
    const totalItem = document.createElement('article');
    totalItem.className = 'booking-item';

    const totalDetails = document.createElement('div');

    const totalTitle = document.createElement('strong');
    totalTitle.textContent = 'TOTAL GENERAL';

    const totalInfo = document.createElement('small');
    totalInfo.textContent = `${bookings.length} cita(s) atendida(s)`;

    const totalAmount = document.createElement('strong');
    totalAmount.textContent = money(totalIncome);
    totalAmount.style.color = 'var(--gold2)';
    totalAmount.style.display = 'block';
    totalAmount.style.marginTop = '6px';
    totalAmount.style.fontSize = '1.15em';

    totalDetails.append(totalTitle, totalInfo, totalAmount);
    totalItem.append(totalDetails);
    container.append(totalItem);
  }

  // REPORTE DE GANANCIAS
  async function loadEarningsReport() {
    const message = $('report-message');
    const dailyList = $('report-daily-list');

    if (!message || !dailyList) return;

    setMessage(message, 'Calculando ganancias…');
    dailyList.innerHTML = '<p class="muted">Consultando ingresos…</p>';

    const weeklyServices = $('report-weekly-services');
    const monthlyServices = $('report-monthly-services');

    if (weeklyServices) {
      weeklyServices.innerHTML = '<p class="muted">Calculando servicios…</p>';
    }

    if (monthlyServices) {
      monthlyServices.innerHTML = '<p class="muted">Calculando servicios…</p>';
    }

    // UTILIZAR LA FECHA SELECCIONADA EN ADMINISTRACIÓN
    const referenceDate = $('admin-date')?.value || todayLocal();

    if (!referenceDate) {
      setMessage(message, 'Selecciona una fecha para calcular el reporte.', 'error');
      return;
    }

    // SEMANA: LUNES A DOMINGO
    const weekStart = getMonday(referenceDate);
    const weekEnd = changeDate(weekStart, 6);

    // MES DE LA FECHA SELECCIONADA
    const monthStart = `${referenceDate.slice(0,7)}-01`;
    const [year, month] = referenceDate.split('-').map(Number);
    const lastDay = new Date(year, month, 0).getDate();
    const monthEnd = `${referenceDate.slice(0,7)}-${String(lastDay).padStart(2,'0')}`;

    // RANGO COMPLETO QUE NECESITAMOS CONSULTAR
    const queryStart = weekStart < monthStart ? weekStart : monthStart;
    const queryEnd = weekEnd > monthEnd ? weekEnd : monthEnd;

    // CONSULTAR CITAS, SERVICIOS Y ADICIONALES
    const { data, error } = await client
      .from('bookings')
      .select('appointment_date,total_price,status,service,beard_addon,eyebrows_addon')
      .gte('appointment_date', queryStart)
      .lte('appointment_date', queryEnd)
      .order('appointment_date')
      .limit(5000);

    if (error) {
      console.error('Error en reporte de ganancias:', error);
      setMessage(message, `No se pudo cargar el reporte: ${readableError(error)}`, 'error');
      dailyList.innerHTML = '<p class="muted">No fue posible consultar las ganancias.</p>';

      if (weeklyServices) {
        weeklyServices.innerHTML = '<p class="muted">No fue posible consultar los servicios.</p>';
      }

      if (monthlyServices) {
        monthlyServices.innerHTML = '<p class="muted">No fue posible consultar los servicios.</p>';
      }

      return;
    }

    // CONSERVAR ÚNICAMENTE LAS CITAS ATENDIDAS
    const attendedBookings = (data || []).filter(b =>
      String(b.status).trim().toLowerCase() === 'atendida'
    );

    console.log('Reporte de ganancias:', {
      fechaReferencia: referenceDate,
      inicioSemana: weekStart,
      finSemana: weekEnd,
      inicioMes: monthStart,
      finMes: monthEnd,
      citasConsultadas: data?.length || 0,
      citasAtendidas: attendedBookings.length,
      registros: attendedBookings
    });

    // CITAS DE LA SEMANA
    const weeklyBookings = attendedBookings.filter(b =>
      b.appointment_date >= weekStart &&
      b.appointment_date <= weekEnd
    );

    // CITAS DEL MES
    const monthlyBookings = attendedBookings.filter(b =>
      b.appointment_date >= monthStart &&
      b.appointment_date <= monthEnd
    );

    // SUMAR INGRESOS
    const weeklyIncome = weeklyBookings.reduce(
      (sum, b) => sum + Number(b.total_price || 0),
      0
    );

    const monthlyIncome = monthlyBookings.reduce(
      (sum, b) => sum + Number(b.total_price || 0),
      0
    );

    // ACTUALIZAR TARJETAS SEMANALES Y MENSUALES
    $('report-weekly-income').textContent = money(weeklyIncome);
    $('report-weekly-count').textContent = weeklyBookings.length;
    $('report-monthly-income').textContent = money(monthlyIncome);
    $('report-monthly-count').textContent = monthlyBookings.length;

    // MOSTRAR RANGO DE LA SEMANA
    $('report-week-range').textContent =
      `${formatDate(weekStart)} al ${formatDate(weekEnd)}`;

    // DESGLOSE POR DÍA
    const days = [
      'Lunes',
      'Martes',
      'Miércoles',
      'Jueves',
      'Viernes',
      'Sábado',
      'Domingo'
    ];

    const dailyTotals = days.map((name, index) => {
      const date = changeDate(weekStart, index);

      const bookingsForDay = weeklyBookings.filter(
        b => b.appointment_date === date
      );

      const total = bookingsForDay.reduce(
        (sum, b) => sum + Number(b.total_price || 0),
        0
      );

      return {
        name,
        date,
        count: bookingsForDay.length,
        total
      };
    });

    dailyList.innerHTML = '';

    dailyTotals.forEach(day => {
      const item = document.createElement('article');
      item.className = 'booking-item';

      const details = document.createElement('div');

      const title = document.createElement('strong');
      title.textContent = `${day.name} · ${formatDate(day.date)}`;

      const info = document.createElement('small');
      info.textContent = `${day.count} corte(s) atendido(s)`;

      const amount = document.createElement('strong');
      amount.textContent = money(day.total);
      amount.style.color = 'var(--gold2)';
      amount.style.display = 'block';
      amount.style.marginTop = '6px';

      details.append(title, info, amount);
      item.append(details);
      dailyList.append(item);
    });

    // MOSTRAR GANANCIAS POR SERVICIO
    renderServicesReport('report-weekly-services', weeklyBookings);
    renderServicesReport('report-monthly-services', monthlyBookings);

    setMessage(
      message,
      `Reporte actualizado. ${weeklyBookings.length} cita(s) atendidas esta semana y ${monthlyBookings.length} este mes.`,
      'success'
    );
  }

  $('report-refresh-button')?.addEventListener('click', loadEarningsReport);

  // HORARIOS BLOQUEADOS
  async function loadBlocked() {
    const date = $('admin-date').value;

    const { data, error } = await client
      .from('blocked_times')
      .select('id,block_date,start_time,duration_minutes,reason')
      .eq('block_date', date)
      .order('start_time');

    const box = $('blocked-list');
    box.innerHTML = '';

    if (error) {
      box.textContent = 'No se pudieron cargar los bloqueos.';
      return;
    }

    if (!data?.length) {
      box.innerHTML = '<p class="muted">No hay horarios bloqueados.</p>';
      return;
    }

    data.forEach(b => {
      const row = document.createElement('div');
      row.className = 'blocked-item';

      const label = document.createElement('span');
      label.textContent = `${String(b.start_time).slice(0,5)} · ${b.duration_minutes} min${b.reason ? ` · ${b.reason}` : ''}`;

      const del = document.createElement('button');
      del.type = 'button';
      del.textContent = 'Quitar bloqueo';

      del.addEventListener('click', async () => {
        if (!confirm('¿Quitar este bloqueo?')) return;

        const { error } = await client
          .from('blocked_times')
          .delete()
          .eq('id', b.id);

        if (error) {
          setMessage($('admin-message'), readableError(error), 'error');
          return;
        }

        await refreshAdmin();
        await loadSlots();
      });

      row.append(label, del);
      box.append(row);
    });
  }

  $('block-form').addEventListener('submit', async e => {
    e.preventDefault();

    const { error } = await client
      .from('blocked_times')
      .insert({
        block_date: $('block-date').value,
        start_time: $('block-time').value,
        duration_minutes: Number($('block-duration').value),
        reason: $('block-reason').value.trim() || null
      });

    if (error) {
      setMessage($('admin-message'), readableError(error), 'error');
      return;
    }

    setMessage($('admin-message'), 'Horario bloqueado correctamente.', 'success');
    $('admin-date').value = $('block-date').value;
    $('block-reason').value = '';
    await refreshAdmin();
    await loadSlots();
  });

  // ACTUALIZACIÓN EN TIEMPO REAL
  function subscribeRealtime() {
    if (realtimeChannel) client.removeChannel(realtimeChannel);

    realtimeChannel = client
      .channel('barber-admin-live')
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'bookings'
      }, () => {
        refreshAdmin();
        loadHistory();
        loadEarningsReport();
      })
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'blocked_times'
      }, () => refreshAdmin())
      .subscribe();
  }

  client.auth.onAuthStateChange((_event, session) => {
    if (!session && !modal.classList.contains('hidden')) showLogin();
  });
})();
