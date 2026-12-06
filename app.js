
(() => {
  const cfg = window.BARBER_CONFIG || {};
  const $ = (id) => document.getElementById(id);
  const client = window.supabase?.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);

  const todayLocal = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  const setMessage = (el, msg, kind = '') => {
    if (!el) return;
    el.textContent = msg || '';
    el.className = `message ${kind}`.trim();
  };

  const readableError = (err) =>
    (err?.message || 'Ocurrió un problema. Intenta de nuevo.').replace(/^.*?: /, '');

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

  if ($('year')) $('year').textContent = new Date().getFullYear();

  if ($('appointment-date')) {
    $('appointment-date').min = todayLocal();
    $('appointment-date').value = todayLocal();
  }

  if ($('admin-date')) $('admin-date').value = todayLocal();

  if ($('block-date')) {
    $('block-date').min = todayLocal();
    $('block-date').value = todayLocal();
  }

  const firstDayOfMonth = `${todayLocal().slice(0, 7)}-01`;

  if ($('history-start')) $('history-start').value = firstDayOfMonth;
  if ($('history-end')) $('history-end').value = todayLocal();

  if (!client) {
    setMessage(
      $('booking-message'),
      'Falta configurar la conexión con Supabase. Revisa config.js.',
      'error'
    );
    if ($('book-button')) $('book-button').disabled = true;
    return;
  }

  // ==========================================
  // SERVICIO Y PRECIO
  // ==========================================

  const service = $('service');

  function calculateTotal() {
    let total = 100;

    if ($('beard-addon')?.checked) total += 40;
    if ($('eyebrows-addon')?.checked) total += 25;

    if ($('total-preview')) {
      $('total-preview').textContent = money(total);
    }

    return total;
  }

  $('beard-addon')?.addEventListener('change', calculateTotal);
  $('eyebrows-addon')?.addEventListener('change', calculateTotal);
  calculateTotal();

  service?.addEventListener('change', () => {
    const home = service.value === 'Corte a domicilio';
    $('address-wrap')?.classList.toggle('hidden', !home);
    if ($('address')) $('address').required = home;
  });

  // ==========================================
  // HORARIOS DISPONIBLES
  // ==========================================

  async function loadSlots() {
    if (!$('appointment-date') || !$('slots')) return;

    const date = $('appointment-date').value;

    selectedTime = null;
    if ($('selected-time')) $('selected-time').value = '';

    const container = $('slots');
    container.innerHTML = '<p class="muted">Consultando disponibilidad…</p>';

    if (!date) {
      container.innerHTML = '<p class="muted">Selecciona una fecha.</p>';
      return;
    }

    const { data, error } = await client.rpc('available_slots', {
      p_date: date
    });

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
      const time = String(row.slot_time).slice(0, 5);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'slot-button';
      btn.textContent = time;

      btn.addEventListener('click', () => {
        container.querySelectorAll('.slot-button').forEach(b =>
          b.classList.remove('selected')
        );

        btn.classList.add('selected');
        selectedTime = time;

        if ($('selected-time')) $('selected-time').value = time;
      });

      container.appendChild(btn);
    });
  }

  $('appointment-date')?.addEventListener('change', loadSlots);
  loadSlots();

  // ==========================================
  // REGISTRAR RESERVACIÓN
  // ==========================================

  $('booking-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();

    const msg = $('booking-message');

    if (!selectedTime) {
      setMessage(msg, 'Primero selecciona uno de los horarios disponibles.', 'error');
      return;
    }

    const button = $('book-button');
    if (!button) return;

    button.disabled = true;
    button.textContent = 'Procesando…';

    const payload = {
      p_customer_name: $('customer-name').value.trim(),
      p_phone: $('phone').value.trim(),
      p_service: service.value,
      p_appointment_date: $('appointment-date').value,
      p_start_time: selectedTime,
      p_address: service.value === 'Corte a domicilio'
        ? $('address').value.trim()
        : null,
      p_beard_addon: $('beard-addon').checked,
      p_eyebrows_addon: $('eyebrows-addon').checked
    };

    const total = calculateTotal();

    try {
      const { data, error } = await client.rpc('create_booking_v2', payload);

      if (error) {
        setMessage(msg, readableError(error), 'error');
        await loadSlots();
        return;
      }

      const confirmation = data?.[0]?.confirmation || 'Reservación recibida';
      const id = data?.[0]?.booking_id;
      const folio = id ? id.slice(0, 8).toUpperCase() : 'Sin folio';

      const extras = [];

      if (payload.p_beard_addon) extras.push('Perfilado de barba (+$40)');
      if (payload.p_eyebrows_addon) extras.push('Perfilado de cejas (+$25)');

      setMessage(
        msg,
        `${confirmation}. Tu cita quedó registrada para el ${payload.p_appointment_date} a las ${selectedTime}. Total: ${money(total)}. Folio: ${folio}. Guarda esta información.`,
        'success'
      );

      const whatsappMessage = [
        'Hola, The Barber Alex.',
        'Acabo de realizar una reservación.',
        '',
        `Nombre: ${payload.p_customer_name}`,
        `Teléfono: ${payload.p_phone}`,
        `Servicio: ${payload.p_service}`,
        ...(extras.length
          ? [`Servicios adicionales: ${extras.join(', ')}`]
          : ['Servicios adicionales: Ninguno']),
        `Fecha: ${payload.p_appointment_date}`,
        `Hora: ${selectedTime}`,
        `Total: ${money(total)}`,
        `Folio: ${folio}`,
        ...(payload.p_address ? [`Dirección: ${payload.p_address}`] : []),
        '',
        '¡Gracias!'
      ].join('\n');

      const whatsappLink = document.createElement('a');

      whatsappLink.href =
        `https://wa.me/529511212559?text=${encodeURIComponent(whatsappMessage)}`;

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
      $('address-wrap')?.classList.add('hidden');
      if ($('address')) $('address').required = false;

      calculateTotal();
      await loadSlots();

    } catch (error) {
      console.error('Error al registrar reservación:', error);
      setMessage(msg, readableError(error), 'error');

    } finally {
      button.disabled = false;
      button.innerHTML = 'Confirmar reservación <span>→</span>';
    }
  });

  // ==========================================
  // PANEL DE ADMINISTRACIÓN
  // ==========================================

  const modal = $('admin-modal');

  $('admin-open')?.addEventListener('click', async () => {
    modal?.classList.remove('hidden');

    const { data: { session } } = await client.auth.getSession();

    if (session) await enterDashboard();
  });

  $('admin-close')?.addEventListener('click', closeAdmin);

  modal?.addEventListener('click', e => {
    if (e.target === modal) closeAdmin();
  });

  function closeAdmin() {
    modal?.classList.add('hidden');
  }

  function showLogin() {
    $('login-panel')?.classList.remove('hidden');
    $('dashboard')?.classList.add('hidden');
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

    $('login-panel')?.classList.add('hidden');
    $('dashboard')?.classList.remove('hidden');

    ensureExpensePanel();
    setupExpenseForm();
    ensureCashClosingPanel();

    await refreshAdmin();
    await loadHistory();
    await loadEarningsReport();
    await loadExpenseReport();
    await loadCashClosingReport();

    subscribeRealtime();
  }

  $('login-form')?.addEventListener('submit', async e => {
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

  $('logout-button')?.addEventListener('click', async () => {
    if (realtimeChannel) await client.removeChannel(realtimeChannel);

    realtimeChannel = null;

    await client.auth.signOut();
    showLogin();

    setMessage($('login-message'), 'Sesión cerrada.', 'success');
  });

  $('admin-date')?.addEventListener('change', async () => {
    await refreshAdmin();
    await loadEarningsReport();
    await loadExpenseReport();

    if ($('cash-closing-date')) {
      $('cash-closing-date').value = $('admin-date').value;
      await loadCashClosingReport();
    }
  });

  // ACTUALIZAR TODOS LOS REPORTES

  $('refresh-button')?.addEventListener('click', async () => {
    await refreshAdmin();
    await loadHistory();
    await loadEarningsReport();
    await loadExpenseReport();
    await loadCashClosingReport();
  });

  // ==========================================
  // RESUMEN Y LISTA DE CITAS
  // ==========================================

  async function refreshAdmin() {
    const date = $('admin-date')?.value;
    if (!date) return;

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

    if ($('summary-total')) $('summary-total').textContent = bookings.length;
    if ($('summary-income')) $('summary-income').textContent = money(income);
    if ($('summary-reserved')) $('summary-reserved').textContent = reserved;
    if ($('summary-attended')) $('summary-attended').textContent = attended;

    setMessage(
      $('admin-message'),
      `${bookings.length} cita(s) para esta fecha.`,
      'success'
    );

    const list = $('booking-list');
    if (!list) return;

    list.innerHTML = '';

    if (!bookings.length) {
      list.innerHTML = '<p class="muted">No hay citas registradas para esta fecha.</p>';
    }

    bookings.forEach(b => {
      const item = document.createElement('article');
      item.className = 'booking-item';

      const details = document.createElement('div');

      const title = document.createElement('strong');
      title.textContent = `${String(b.start_time).slice(0, 5)} · ${b.customer_name}`;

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

  // ==========================================
  // MARCAR CITA COMO ATENDIDA
  // ==========================================

  async function markAttended(id) {
    if (!confirm('¿Confirmas que esta cita ya fue atendida? Se sumará al ingreso del día.')) {
      return;
    }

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
    await loadExpenseReport();
    await loadCashClosingReport();
  }

  // ==========================================
  // CANCELAR CITA
  // ==========================================

  async function cancelBooking(id) {
    if (!confirm('¿Deseas cancelar esta cita? El horario volverá a estar disponible.')) {
      return;
    }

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
    await loadExpenseReport();
    await loadCashClosingReport();
  }

  // ==========================================
  // HISTORIAL DE CITAS
  // ==========================================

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

      setMessage(
        message,
        'La fecha inicial no puede ser posterior a la fecha final.',
        'error'
      );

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

      setMessage(
        message,
        `No se pudo cargar el historial: ${readableError(error)}`,
        'error'
      );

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

      title.textContent =
        `${formatDate(b.appointment_date)} · ${String(b.start_time).slice(0, 5)} · ${b.customer_name || 'Sin nombre'}`;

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
  // FUNCIONES DE FECHAS
  // ==========================================

  function changeDate(dateString, days) {
    const [year, month, day] = dateString.split('-').map(Number);
    const date = new Date(year, month - 1, day);

    date.setDate(date.getDate() + days);

    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }

  function getMonday(dateString) {
    const [year, month, day] = dateString.split('-').map(Number);
    const date = new Date(year, month - 1, day);

    const weekday = date.getDay();
    const difference = weekday === 0 ? -6 : 1 - weekday;

    date.setDate(date.getDate() + difference);

    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }

  // ==========================================
  // DESGLOSE DE SERVICIOS
  // ==========================================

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

  // ==========================================
  // REPORTE DE GANANCIAS SEMANAL Y MENSUAL
  // ==========================================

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

    const referenceDate = $('admin-date')?.value || todayLocal();

    if (!referenceDate) {
      setMessage(message, 'Selecciona una fecha para calcular el reporte.', 'error');
      return;
    }

    const weekStart = getMonday(referenceDate);
    const weekEnd = changeDate(weekStart, 6);

    const monthStart = `${referenceDate.slice(0, 7)}-01`;

    const [year, month] = referenceDate.split('-').map(Number);
    const lastDay = new Date(year, month, 0).getDate();

    const monthEnd =
      `${referenceDate.slice(0, 7)}-${String(lastDay).padStart(2, '0')}`;

    const queryStart = weekStart < monthStart ? weekStart : monthStart;
    const queryEnd = weekEnd > monthEnd ? weekEnd : monthEnd;

    const { data, error } = await client
      .from('bookings')
      .select('appointment_date,total_price,status,service,beard_addon,eyebrows_addon')
      .gte('appointment_date', queryStart)
      .lte('appointment_date', queryEnd)
      .order('appointment_date')
      .limit(5000);

    if (error) {
      console.error('Error en reporte de ganancias:', error);

      setMessage(
        message,
        `No se pudo cargar el reporte: ${readableError(error)}`,
        'error'
      );

      dailyList.innerHTML =
        '<p class="muted">No fue posible consultar las ganancias.</p>';

      if (weeklyServices) {
        weeklyServices.innerHTML =
          '<p class="muted">No fue posible consultar los servicios.</p>';
      }

      if (monthlyServices) {
        monthlyServices.innerHTML =
          '<p class="muted">No fue posible consultar los servicios.</p>';
      }

      return;
    }

    const attendedBookings = (data || []).filter(b =>
      String(b.status).trim().toLowerCase() === 'atendida'
    );

    const weeklyBookings = attendedBookings.filter(b =>
      b.appointment_date >= weekStart &&
      b.appointment_date <= weekEnd
    );

    const monthlyBookings = attendedBookings.filter(b =>
      b.appointment_date >= monthStart &&
      b.appointment_date <= monthEnd
    );

    const weeklyIncome = weeklyBookings.reduce(
      (sum, b) => sum + Number(b.total_price || 0),
      0
    );

    const monthlyIncome = monthlyBookings.reduce(
      (sum, b) => sum + Number(b.total_price || 0),
      0
    );

    if ($('report-weekly-income')) {
      $('report-weekly-income').textContent = money(weeklyIncome);
    }

    if ($('report-weekly-count')) {
      $('report-weekly-count').textContent = weeklyBookings.length;
    }

    if ($('report-monthly-income')) {
      $('report-monthly-income').textContent = money(monthlyIncome);
    }

    if ($('report-monthly-count')) {
      $('report-monthly-count').textContent = monthlyBookings.length;
    }

    if ($('report-week-range')) {
      $('report-week-range').textContent =
        `${formatDate(weekStart)} al ${formatDate(weekEnd)}`;
    }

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

    renderServicesReport('report-weekly-services', weeklyBookings);
    renderServicesReport('report-monthly-services', monthlyBookings);

    setMessage(
      message,
      `Reporte actualizado. ${weeklyBookings.length} cita(s) atendidas esta semana y ${monthlyBookings.length} este mes.`,
      'success'
    );
  }

  $('report-refresh-button')?.addEventListener('click', loadEarningsReport);

  // ==========================================
  // CONTROL DE GASTOS Y UTILIDAD NETA
  // ==========================================

  function ensureExpensePanel() {
    const dashboard = $('dashboard');
    if (!dashboard) return;

    let panel = $('expenses-panel');

    if (!panel) {
      panel = document.createElement('section');
      panel.id = 'expenses-panel';
      panel.className = 'history-panel';
      dashboard.appendChild(panel);
    } else if (panel.parentElement !== dashboard) {
      dashboard.appendChild(panel);
    }

    panel.innerHTML = `
      <div class="history-heading">
        <div>
          <p class="eyebrow">CONTROL FINANCIERO</p>
          <h3>Gastos y utilidad neta</h3>
          <p class="muted">
            Registra tus gastos y consulta cuánto queda después de descontarlos.
          </p>
        </div>
      </div>

      <div class="summary-grid">
        <div class="summary-card">
          <span>Ingresos semanales</span>
          <strong id="expense-week-income">$0</strong>
        </div>

        <div class="summary-card">
          <span>Gastos semanales</span>
          <strong id="expense-week-total">$0</strong>
        </div>

        <div class="summary-card">
          <span>Utilidad neta semanal</span>
          <strong id="expense-week-net">$0</strong>
        </div>

        <div class="summary-card">
          <span>Ingresos mensuales</span>
          <strong id="expense-month-income">$0</strong>
        </div>

        <div class="summary-card">
          <span>Gastos mensuales</span>
          <strong id="expense-month-total">$0</strong>
        </div>

        <div class="summary-card">
          <span>Utilidad neta mensual</span>
          <strong id="expense-month-net">$0</strong>
        </div>
      </div>

      <h3>Registrar un gasto</h3>

      <div id="expense-form" class="block-form">
        <label>
          Fecha del gasto
          <input type="date" id="expense-date" required>
        </label>

        <label>
          Categoría
          <select id="expense-category" required>
            <option value="Productos y materiales">Productos y materiales</option>
            <option value="Mantenimiento de máquinas">Mantenimiento de máquinas</option>
            <option value="Herramientas">Herramientas</option>
            <option value="Servicios">Servicios</option>
            <option value="Otros">Otros</option>
          </select>
        </label>

        <label>
          Descripción
          <input
            type="text"
            id="expense-description"
            maxlength="200"
            placeholder="Ej. Compra de navajas">
        </label>

        <label>
          Importe del gasto ($)
          <input
            type="number"
            id="expense-amount"
            min="0.01"
            step="0.01"
            required
            placeholder="Ej. 150">
        </label>

        <button
          class="primary-button"
          id="expense-submit"
          type="button">
          Guardar gasto
        </button>
      </div>

      <p id="expense-message" class="message" role="status"></p>

      <div class="history-heading">
        <div>
          <h3>Historial de gastos</h3>
          <p class="muted" id="expense-period-label">
            Semana y mes de la fecha seleccionada.
          </p>
        </div>
      </div>

      <button
        type="button"
        class="outline-button"
        id="expense-refresh-button">
        Actualizar gastos
      </button>

      <div id="expense-list" class="booking-list">
        <p class="muted">Cargando gastos...</p>
      </div>

      <p class="fine-print">
        La utilidad neta se calcula restando los gastos registrados
        a los ingresos de las citas atendidas.
      </p>
    `;

    if ($('expense-date')) $('expense-date').value = todayLocal();
  }

  function renderExpenseList(expenses) {
    const list = $('expense-list');
    if (!list) return;

    list.innerHTML = '';

    if (!expenses.length) {
      list.innerHTML =
        '<p class="muted">No hay gastos registrados en este periodo.</p>';
      return;
    }

    expenses.forEach(expense => {
      const item = document.createElement('article');
      item.className = 'booking-item';

      const details = document.createElement('div');

      const title = document.createElement('strong');
      title.textContent =
        `${formatDate(expense.expense_date)} · ${expense.category}`;

      const description = document.createElement('small');
      description.textContent = expense.description || 'Sin descripción';

      const amount = document.createElement('strong');
      amount.textContent = money(expense.amount);
      amount.style.color = 'var(--gold2)';
      amount.style.display = 'block';
      amount.style.marginTop = '6px';

      details.append(title, description, amount);

      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'cancel';
      del.textContent = 'Eliminar';

      del.addEventListener('click', async () => {
        if (!confirm(`¿Deseas eliminar este gasto de ${money(expense.amount)}?`)) {
          return;
        }

        del.disabled = true;
        del.textContent = 'Eliminando...';

        try {
          const { error } = await client
            .from('barber_expenses')
            .delete()
            .eq('id', expense.id);

          if (error) {
            del.disabled = false;
            del.textContent = 'Eliminar';

            setMessage(
              $('expense-message'),
              readableError(error),
              'error'
            );

            return;
          }

          setMessage(
            $('expense-message'),
            'Gasto eliminado correctamente.',
            'success'
          );

          await loadExpenseReport();
          await loadCashClosingReport();

        } catch (error) {
          del.disabled = false;
          del.textContent = 'Eliminar';

          setMessage(
            $('expense-message'),
            readableError(error),
            'error'
          );
        }
      });

      item.append(details, del);
      list.append(item);
    });
  }

  async function loadExpenseReport() {
    const panel = $('expenses-panel');
    if (!panel) return;

    const referenceDate = $('admin-date')?.value || todayLocal();
    if (!referenceDate) return;

    const weekStart = getMonday(referenceDate);
    const weekEnd = changeDate(weekStart, 6);

    const monthStart = `${referenceDate.slice(0, 7)}-01`;

    const [year, month] = referenceDate.split('-').map(Number);
    const lastDay = new Date(year, month, 0).getDate();

    const monthEnd =
      `${referenceDate.slice(0, 7)}-${String(lastDay).padStart(2, '0')}`;

    const queryStart = weekStart < monthStart ? weekStart : monthStart;
    const queryEnd = weekEnd > monthEnd ? weekEnd : monthEnd;

    setMessage(
      $('expense-message'),
      'Actualizando información financiera...'
    );

    try {
      const [bookingResult, expenseResult] = await Promise.all([
        client
          .from('bookings')
          .select('appointment_date,total_price,status')
          .gte('appointment_date', queryStart)
          .lte('appointment_date', queryEnd)
          .eq('status', 'atendida')
          .limit(5000),

        client
          .from('barber_expenses')
          .select('id,expense_date,category,description,amount')
          .gte('expense_date', queryStart)
          .lte('expense_date', queryEnd)
          .order('expense_date', { ascending: false })
          .limit(5000)
      ]);

      if (bookingResult.error || expenseResult.error) {
        const error = bookingResult.error || expenseResult.error;

        console.error('Error en control financiero:', error);

        setMessage(
          $('expense-message'),
          `No se pudo cargar la información: ${readableError(error)}`,
          'error'
        );

        return;
      }

      const bookings = bookingResult.data || [];
      const expenses = expenseResult.data || [];

      const weeklyBookings = bookings.filter(b =>
        b.appointment_date >= weekStart &&
        b.appointment_date <= weekEnd
      );

      const monthlyBookings = bookings.filter(b =>
        b.appointment_date >= monthStart &&
        b.appointment_date <= monthEnd
      );

      const weeklyExpenses = expenses.filter(e =>
        e.expense_date >= weekStart &&
        e.expense_date <= weekEnd
      );

      const monthlyExpenses = expenses.filter(e =>
        e.expense_date >= monthStart &&
        e.expense_date <= monthEnd
      );

      const sumBookings = rows =>
        rows.reduce((sum, row) => sum + Number(row.total_price || 0), 0);

      const sumExpenses = rows =>
        rows.reduce((sum, row) => sum + Number(row.amount || 0), 0);

      const weeklyIncome = sumBookings(weeklyBookings);
      const monthlyIncome = sumBookings(monthlyBookings);

      const weeklyExpenseTotal = sumExpenses(weeklyExpenses);
      const monthlyExpenseTotal = sumExpenses(monthlyExpenses);

      const weeklyNet = weeklyIncome - weeklyExpenseTotal;
      const monthlyNet = monthlyIncome - monthlyExpenseTotal;

      const values = {
        'expense-week-income': money(weeklyIncome),
        'expense-week-total': money(weeklyExpenseTotal),
        'expense-week-net': money(weeklyNet),
        'expense-month-income': money(monthlyIncome),
        'expense-month-total': money(monthlyExpenseTotal),
        'expense-month-net': money(monthlyNet)
      };

      Object.entries(values).forEach(([id, value]) => {
        const element = $(id);
        if (element) element.textContent = value;
      });

      const periodLabel = $('expense-period-label');

      if (periodLabel) {
        periodLabel.textContent =
          `Semana: ${formatDate(weekStart)} al ${formatDate(weekEnd)} · Mes: ${formatDate(monthStart)} al ${formatDate(monthEnd)}`;
      }

      renderExpenseList(expenses);

      setMessage(
        $('expense-message'),
        `${expenses.length} gasto(s) registrado(s) en el periodo consultado.`,
        'success'
      );

    } catch (error) {
      console.error('Error inesperado en el reporte financiero:', error);

      setMessage(
        $('expense-message'),
        `No se pudo actualizar la información: ${readableError(error)}`,
        'error'
      );
    }
  }

  // ==========================================
  // GUARDAR GASTOS
  // ==========================================

  function setupExpenseForm() {
    const dashboard = $('dashboard');

    if (!dashboard || dashboard.dataset.expenseEvents === 'true') {
      return;
    }

    dashboard.dataset.expenseEvents = 'true';

    dashboard.addEventListener('click', async (event) => {
      const target = event.target;
      if (!target) return;

      const saveButton = target.closest?.('#expense-submit');

      if (saveButton) {
        event.preventDefault();

        const button = saveButton;
        if (button.disabled) return;

        const amount = Number($('expense-amount')?.value);
        const date = $('expense-date')?.value;
        const category = $('expense-category')?.value;
        const description =
          $('expense-description')?.value.trim() || null;

        const message = $('expense-message');

        if (!date) {
          setMessage(message, 'Selecciona la fecha del gasto.', 'error');
          return;
        }

        if (!Number.isFinite(amount) || amount <= 0) {
          setMessage(
            message,
            'Escribe un importe válido mayor que cero.',
            'error'
          );
          return;
        }

        if (!category) {
          setMessage(
            message,
            'Selecciona una categoría.',
            'error'
          );
          return;
        }

        button.disabled = true;
        button.textContent = 'Guardando...';

        const payload = {
          expense_date: date,
          category,
          description,
          amount
        };

        try {
          const { error } = await client
            .from('barber_expenses')
            .insert(payload);

          if (error) {
            console.error('Error al guardar gasto:', error);

            setMessage(
              message,
              `No se pudo guardar el gasto: ${readableError(error)}`,
              'error'
            );

            return;
          }

          if ($('expense-description')) $('expense-description').value = '';
          if ($('expense-amount')) $('expense-amount').value = '';
          if ($('expense-date')) $('expense-date').value = date;

          setMessage(
            message,
            'Gasto registrado correctamente.',
            'success'
          );

          await loadExpenseReport();
          await loadCashClosingReport();

        } catch (error) {
          console.error('Error inesperado al guardar gasto:', error);

          setMessage(
            message,
            `Ocurrió un problema: ${readableError(error)}`,
            'error'
          );

        } finally {
          button.disabled = false;
          button.textContent = 'Guardar gasto';
        }

        return;
      }

      const refreshButton = target.closest?.('#expense-refresh-button');

      if (refreshButton) {
        event.preventDefault();
        await loadExpenseReport();
      }
    });
  }

  // ==========================================
  // CORTE DE CAJA DIARIO
  // ==========================================

  function ensureCashClosingPanel() {
    const dashboard = $('dashboard');
    if (!dashboard) return;

    let panel = $('cash-closing-panel');

    if (!panel) {
      panel = document.createElement('section');
      panel.id = 'cash-closing-panel';
      panel.className = 'history-panel';
      dashboard.appendChild(panel);
    } else if (panel.parentElement !== dashboard) {
      dashboard.appendChild(panel);
    }

    panel.innerHTML = `
      <div class="history-heading">
        <div>
          <p class="eyebrow">RESUMEN DEL NEGOCIO</p>
          <h3>Corte de caja diario</h3>
          <p class="muted">
            Consulta cuánto ingresó, cuánto gastaste y cuál fue tu utilidad del día.
          </p>
        </div>
      </div>

      <div class="block-form">
        <label>
          Selecciona el día que deseas consultar
          <input type="date" id="cash-closing-date" value="${todayLocal()}">
        </label>

        <button
          type="button"
          class="primary-button"
          id="cash-closing-refresh">
          Consultar corte de caja
        </button>

        <button
          type="button"
          class="outline-button"
          id="cash-closing-print">
          Imprimir / Guardar en PDF
        </button>
      </div>

      <p id="cash-closing-message" class="message" role="status"></p>

      <div class="summary-grid">
        <div class="summary-card">
          <span>Citas atendidas</span>
          <strong id="cash-closing-count">0</strong>
        </div>

        <div class="summary-card">
          <span>Ingresos del día</span>
          <strong id="cash-closing-income">$0</strong>
        </div>

        <div class="summary-card">
          <span>Gastos del día</span>
          <strong id="cash-closing-expenses">$0</strong>
        </div>

        <div class="summary-card">
          <span>Utilidad neta del día</span>
          <strong id="cash-closing-net">$0</strong>
        </div>
      </div>

      <div class="history-heading">
        <div>
          <h3>Servicios realizados</h3>
          <p class="muted">Desglose de los servicios que generaron ingresos en esta fecha.</p>
        </div>
      </div>

      <div id="cash-closing-services" class="booking-list">
        <p class="muted">Selecciona una fecha para consultar.</p>
      </div>

      <div class="history-heading">
        <div>
          <h3>Gastos del día</h3>
          <p class="muted">Detalle de los gastos registrados para esta fecha.</p>
        </div>
      </div>

      <div id="cash-closing-expense-list" class="booking-list">
        <p class="muted">Selecciona una fecha para consultar.</p>
      </div>

      <p class="fine-print">
        El corte considera como ingresos únicamente las citas marcadas como atendidas.
        Las citas reservadas o canceladas no se suman al ingreso.
      </p>
    `;

    const dateInput = $('cash-closing-date');

    if (dateInput) {
      dateInput.value = $('admin-date')?.value || todayLocal();

      dateInput.addEventListener('change', loadCashClosingReport);
    }

    $('cash-closing-refresh')?.addEventListener(
      'click',
      loadCashClosingReport
    );

    $('cash-closing-print')?.addEventListener(
      'click',
      printCashClosingReport
    );
  }

  function renderCashClosingExpenses(expenses) {
    const list = $('cash-closing-expense-list');
    if (!list) return;

    list.innerHTML = '';

    if (!expenses.length) {
      list.innerHTML =
        '<p class="muted">No hay gastos registrados para este día.</p>';
      return;
    }

    expenses.forEach(expense => {
      const item = document.createElement('article');
      item.className = 'booking-item';

      const details = document.createElement('div');

      const title = document.createElement('strong');
      title.textContent = expense.category || 'Gasto';

      const description = document.createElement('small');
      description.textContent = expense.description || 'Sin descripción';

      const amount = document.createElement('strong');
      amount.textContent = money(expense.amount);
      amount.style.color = 'var(--gold2)';
      amount.style.display = 'block';
      amount.style.marginTop = '6px';

      details.append(title, description, amount);
      item.append(details);
      list.append(item);
    });
  }

  async function loadCashClosingReport() {
    const date = $('cash-closing-date')?.value;
    const message = $('cash-closing-message');

    if (!date || !message) return;

    setMessage(message, 'Calculando corte de caja…');

    const servicesList = $('cash-closing-services');
    const expensesList = $('cash-closing-expense-list');

    if (servicesList) {
      servicesList.innerHTML = '<p class="muted">Consultando servicios…</p>';
    }

    if (expensesList) {
      expensesList.innerHTML = '<p class="muted">Consultando gastos…</p>';
    }

    try {
      const [bookingResult, expenseResult] = await Promise.all([
        client
          .from('bookings')
          .select('id,customer_name,service,total_price,status,beard_addon,eyebrows_addon,start_time')
          .eq('appointment_date', date)
          .eq('status', 'atendida')
          .order('start_time'),

        client
          .from('barber_expenses')
          .select('id,expense_date,category,description,amount')
          .eq('expense_date', date)
          .order('category')
      ]);

      if (bookingResult.error || expenseResult.error) {
        const error = bookingResult.error || expenseResult.error;

        console.error('Error al consultar corte de caja:', error);

        setMessage(
          message,
          `No se pudo consultar el corte: ${readableError(error)}`,
          'error'
        );

        return;
      }

      const bookings = bookingResult.data || [];
      const expenses = expenseResult.data || [];

      const income = bookings.reduce(
        (sum, booking) => sum + Number(booking.total_price || 0),
        0
      );

      const expenseTotal = expenses.reduce(
        (sum, expense) => sum + Number(expense.amount || 0),
        0
      );

      const net = income - expenseTotal;

      if ($('cash-closing-count')) {
        $('cash-closing-count').textContent = bookings.length;
      }

      if ($('cash-closing-income')) {
        $('cash-closing-income').textContent = money(income);
      }

      if ($('cash-closing-expenses')) {
        $('cash-closing-expenses').textContent = money(expenseTotal);
      }

      if ($('cash-closing-net')) {
        $('cash-closing-net').textContent = money(net);
      }

      renderServicesReport('cash-closing-services', bookings);
      renderCashClosingExpenses(expenses);

      setMessage(
        message,
        `Corte de caja del ${formatDate(date)} actualizado correctamente.`,
        'success'
      );

    } catch (error) {
      console.error('Error inesperado en corte de caja:', error);

      setMessage(
        message,
        `No se pudo calcular el corte: ${readableError(error)}`,
        'error'
      );
    }
  }

  // ==========================================
  // IMPRIMIR / GUARDAR CORTE DE CAJA EN PDF
  // ==========================================

  function printCashClosingReport() {
    const date = $('cash-closing-date')?.value;

    if (!date) {
      alert('Selecciona una fecha para imprimir el corte de caja.');
      return;
    }

    const popup = window.open('', '_blank');

    if (!popup) {
      alert(
        'Tu navegador bloqueó la ventana de impresión. Permite las ventanas emergentes para este sitio.'
      );
      return;
    }

    const getText = (id) =>
      $(id)?.innerText?.trim() || 'Sin información';

    const escapeHTML = (text) =>
      String(text).replace(/[&<>"']/g, character => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#039;'
      })[character]);

    const report = {
      date: formatDate(date),
      count: getText('cash-closing-count'),
      income: getText('cash-closing-income'),
      expenses: getText('cash-closing-expenses'),
      net: getText('cash-closing-net'),
      services: getText('cash-closing-services'),
      expenseDetails: getText('cash-closing-expense-list')
    };

    popup.document.open();

    popup.document.write(`
      <!DOCTYPE html>
      <html lang="es">
      <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>Corte de caja - The Barber Alex</title>

        <style>
          * {
            box-sizing: border-box;
          }

          body {
            font-family: Arial, sans-serif;
            color: #222;
            margin: 35px;
            line-height: 1.5;
          }

          .header {
            text-align: center;
            border-bottom: 3px solid #b58b32;
            padding-bottom: 18px;
            margin-bottom: 25px;
          }

          h1 {
            margin: 0;
            font-size: 27px;
            letter-spacing: 2px;
          }

          .gold {
            color: #a47a24;
          }

          .date {
            margin-top: 8px;
            font-size: 15px;
          }

          h2 {
            font-size: 17px;
            border-bottom: 1px solid #ccc;
            padding-bottom: 7px;
            margin-top: 25px;
          }

          .summary {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 12px;
          }

          .card {
            border: 1px solid #ddd;
            padding: 15px;
            border-radius: 7px;
          }

          .card span {
            display: block;
            color: #666;
            font-size: 12px;
          }

          .card strong {
            display: block;
            font-size: 22px;
            margin-top: 5px;
          }

          .net {
            border: 2px solid #b58b32;
          }

          pre {
            font-family: Arial, sans-serif;
            white-space: pre-wrap;
            overflow-wrap: break-word;
            font-size: 13px;
            line-height: 1.6;
          }

          .footer {
            margin-top: 40px;
            padding-top: 15px;
            border-top: 1px solid #ccc;
            text-align: center;
            font-size: 12px;
            color: #666;
          }

          @media print {
            body {
              margin: 15mm;
            }

            .card {
              break-inside: avoid;
            }
          }
        </style>
      </head>

      <body>
        <div class="header">
          <h1>THE BARBER <span class="gold">ALEX</span></h1>
          <div class="date">CORTE DE CAJA DIARIO</div>
          <div class="date">${escapeHTML(report.date)}</div>
          <p>Miahuatlán de Porfirio Díaz, Oaxaca</p>
        </div>

        <h2>Resumen financiero</h2>

        <div class="summary">
          <div class="card">
            <span>Citas atendidas</span>
            <strong>${escapeHTML(report.count)}</strong>
          </div>

          <div class="card">
            <span>Ingresos del día</span>
            <strong>${escapeHTML(report.income)}</strong>
          </div>

          <div class="card">
            <span>Gastos del día</span>
            <strong>${escapeHTML(report.expenses)}</strong>
          </div>

          <div class="card net">
            <span>UTILIDAD NETA</span>
            <strong>${escapeHTML(report.net)}</strong>
          </div>
        </div>

        <h2>Servicios realizados</h2>
        <pre>${escapeHTML(report.services)}</pre>

        <h2>Gastos del día</h2>
        <pre>${escapeHTML(report.expenseDetails)}</pre>

        <div class="footer">
          <strong>THE BARBER ALEX</strong>
          <p>Comprobante de control financiero diario.</p>
          <p>Documento generado desde el panel de administración.</p>
        </div>

        <script>
          window.onload = function() {
            window.focus();
            window.print();
          };
        <\/script>
      </body>
      </html>
    `);

    popup.document.close();
  }

  // ==========================================
  // HORARIOS BLOQUEADOS
  // ==========================================

  async function loadBlocked() {
    const date = $('admin-date')?.value;
    if (!date) return;

    const { data, error } = await client
      .from('blocked_times')
      .select('id,block_date,start_time,duration_minutes,reason')
      .eq('block_date', date)
      .order('start_time');

    const box = $('blocked-list');
    if (!box) return;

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

      label.textContent =
        `${String(b.start_time).slice(0, 5)} · ${b.duration_minutes} min${b.reason ? ` · ${b.reason}` : ''}`;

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

  $('block-form')?.addEventListener('submit', async e => {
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

    setMessage(
      $('admin-message'),
      'Horario bloqueado correctamente.',
      'success'
    );

    $('admin-date').value = $('block-date').value;
    $('block-reason').value = '';

    await refreshAdmin();
    await loadSlots();
    await loadEarningsReport();
    await loadExpenseReport();

    if ($('cash-closing-date')) {
      $('cash-closing-date').value = $('admin-date').value;
      await loadCashClosingReport();
    }
  });

  // ==========================================
  // ACTUALIZACIÓN EN TIEMPO REAL
  // ==========================================

  function subscribeRealtime() {
    if (realtimeChannel) {
      client.removeChannel(realtimeChannel);
    }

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
        loadExpenseReport();
        loadCashClosingReport();
      })
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'blocked_times'
      }, () => refreshAdmin())
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'barber_expenses'
      }, () => {
        loadExpenseReport();
        loadCashClosingReport();
      })
      .subscribe();
  }

  client.auth.onAuthStateChange((_event, session) => {
    if (!session && !modal?.classList.contains('hidden')) {
      showLogin();
    }
  });
})();
