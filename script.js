let citas = [];
let doctores = [];
let audioPermitido = false;
let idPacienteActual = null;
let estadoActualPaciente = null;

document.addEventListener('DOMContentLoaded', () => {
    iniciarReloj();
    escucharColecciones();
});

function iniciarReloj() {
    const update = () => {
        const ahora = new Date();
        document.getElementById('live-time').innerText = ahora.toLocaleTimeString('es-BO', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        document.getElementById('live-date').innerText = ahora.toLocaleDateString('es-BO', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
    };
    update();
    setInterval(update, 1000);
}

function activarAudio() {
    audioPermitido = true;
    const notice = document.getElementById('audio-notice');
    if (notice) notice.style.display = 'none';
}

function escucharColecciones() {
    db.collection('doctores').onSnapshot(snapshot => {
        doctores = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        renderPantalla();
    });

    db.collection('citas').onSnapshot(snapshot => {
        citas = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        renderPantalla();
    });
}

function renderPantalla() {
    const tbody = document.getElementById('tabla-proximos-turnos');
    tbody.innerHTML = '';

    const citasPendientes = citas.filter(c => c.estado !== 'Atendido');
    citasPendientes.sort((a, b) => (a.fecha + a.hora).localeCompare(b.fecha + b.hora));

    let pacienteEnAtencion = null;

    citasPendientes.forEach(c => {
        const doctor = doctores.find(d => d.id == c.doctorId);
        const doctorNombre = doctor ? doctor.nombre : 'Médico General';
        const especialidad = doctor ? doctor.especialidad : 'Especialidad';
        const matriculaTexto = c.pacienteMatricula || '--';

        if (c.estado === 'Llamando' || c.estado === 'Atendiendo') {
            pacienteEnAtencion = { ...c, doctorNombre, especialidad, matriculaTexto };
        }

        const tr = document.createElement('tr');
        if (c.estado === 'Llamando') {
            tr.className = 'calling-row';
        }

        tr.innerHTML = `
      <td><strong>${c.hora} hs</strong></td>
      <td><strong>${c.pacienteNombre}</strong></td>
      <td>${matriculaTexto}</td>
      <td>${doctorNombre} <br><small class="table-subtext">${especialidad}</small></td>
      <td>
        <button class="btn-action btn-pass" onclick="hacerPasarPaciente('${c.id}')">
          <i class="fa-solid fa-volume-high"></i> Hacer Pasar
        </button>
      </td>
    `;
        tbody.appendChild(tr);
    });

    const contenedorBotonDinamico = document.getElementById('contenedor-boton-dinamico');
    const badgeEstado = document.getElementById('badge-estado-turno');

    if (pacienteEnAtencion) {
        document.getElementById('current-patient').innerText = pacienteEnAtencion.pacienteNombre;
        document.getElementById('current-matricula').innerText = `Matrícula: ${pacienteEnAtencion.matriculaTexto}`;
        document.getElementById('current-doctor').innerText = pacienteEnAtencion.doctorNombre;
        document.getElementById('current-spec').innerText = pacienteEnAtencion.especialidad;
        document.getElementById('current-time').innerText = pacienteEnAtencion.hora;
        idPacienteActual = pacienteEnAtencion.id;
        estadoActualPaciente = pacienteEnAtencion.estado;

        if (pacienteEnAtencion.estado === 'Llamando') {
            badgeEstado.innerText = 'LLAMANDO A SALA';
            badgeEstado.style.backgroundColor = '#34d399';
            contenedorBotonDinamico.innerHTML = `
        <button class="btn-control btn-start" onclick="empezarConsultaActual()">
          <i class="fa-solid fa-play"></i> Empezar Consulta
        </button>
      `;
        } else if (pacienteEnAtencion.estado === 'Atendiendo') {
            badgeEstado.innerText = 'ATENDIENDO';
            badgeEstado.style.backgroundColor = '#22c55e';
            contenedorBotonDinamico.innerHTML = `
        <button class="btn-control btn-finish" onclick="finalizarTurnoActual()">
          <i class="fa-solid fa-check-circle"></i> Finalizar Consulta
        </button>
      `;
        }
    } else {
        document.getElementById('current-patient').innerText = "Sin paciente en sala";
        document.getElementById('current-matricula').innerText = "Matrícula: --";
        document.getElementById('current-doctor').innerText = "Esperando asignación";
        document.getElementById('current-spec').innerText = "--";
        document.getElementById('current-time').innerText = "--:--";
        badgeEstado.innerText = 'TURNO EN ESPERA';
        badgeEstado.style.backgroundColor = '#34d399';
        idPacienteActual = null;
        estadoActualPaciente = null;

        contenedorBotonDinamico.innerHTML = `
      <button class="btn-control btn-start" disabled>
        <i class="fa-solid fa-play"></i> Empezar Consulta
      </button>
    `;
    }
}

function hacerPasarPaciente(idCita) {
    db.collection('citas').doc(idCita).update({
        estado: 'Llamando'
    }).then(() => {
        const cita = citas.find(c => c.id === idCita);
        if (cita) {
            const doctor = doctores.find(d => d.id == cita.doctorId);
            const docNombre = doctor ? doctor.nombre : 'Médico Especialista';

            reproducirSonidoHospital(() => {
                lanzarVoz(`Atención por favor. ${cita.pacienteNombre}, pase a sala con ${docNombre}.`);
            });
        }
    });
}

function llamarTurnoActual() {
    if (!idPacienteActual) return;
    const cita = citas.find(c => c.id === idPacienteActual);
    if (cita) {
        const doctor = doctores.find(d => d.id == cita.doctorId);
        const docNombre = doctor ? doctor.nombre : 'Médico Especialista';

        reproducirSonidoHospital(() => {
            lanzarVoz(`Repito. ${cita.pacienteNombre}, pase a sala con ${docNombre}.`);
        });
    }
}

function empezarConsultaActual() {
    if (!idPacienteActual) return;
    db.collection('citas').doc(idPacienteActual).update({
        estado: 'Atendiendo'
    });
}

function finalizarTurnoActual() {
    if (!idPacienteActual) return;
    db.collection('citas').doc(idPacienteActual).update({
        estado: 'Atendido'
    }).then(() => {
        idPacienteActual = null;
        estadoActualPaciente = null;
    });
}

function reproducirSonidoHospital(callback) {
    if (!audioPermitido) {
        if (callback) callback();
        return;
    }

    try {
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        const ctx = new AudioContext();

        const emitirTono = (frecuencia, tiempoInicio, duracion) => {
            const oscilador = ctx.createOscillator();
            const ganancia = ctx.createGain();

            oscilador.type = 'sine';
            oscilador.frequency.value = frecuencia;

            ganancia.gain.setValueAtTime(0.15, ctx.currentTime + tiempoInicio);
            ganancia.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + tiempoInicio + duracion);

            oscilador.connect(ganancia);
            ganancia.connect(ctx.destination);

            oscilador.start(ctx.currentTime + tiempoInicio);
            oscilador.stop(ctx.currentTime + tiempoInicio + duracion);
        };

        emitirTono(880, 0.0, 0.15);
        emitirTono(880, 0.25, 0.15);

        if (callback) {
            setTimeout(callback, 600);
        }
    } catch (e) {
        console.error("Error de audio:", e);
        if (callback) callback();
    }
}

function lanzarVoz(mensaje) {
    if (!('speechSynthesis' in window)) return;

    window.speechSynthesis.cancel();

    const utterance = new SpeechSynthesisUtterance(mensaje);
    utterance.lang = 'es-ES';
    utterance.rate = 0.9;
    utterance.pitch = 1.0;

    const voces = window.speechSynthesis.getVoices();
    const vozEspanol = voces.find(v => v.lang.includes('es'));
    if (vozEspanol) {
        utterance.voice = vozEspanol;
    }

    window.speechSynthesis.speak(utterance);
}