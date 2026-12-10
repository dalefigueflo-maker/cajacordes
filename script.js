// Referencias a colecciones en Firestore
const doctoresRef = db.collection("doctores");
const registrosRef = db.collection("registros_acceso");

const DESCANSO_ESCANEO_MS = 3000; // 3 segundos de descanso entre cada escaneo

let html5QrcodeScanner = null;
let isScanning = false;
let cooldownUntil = 0;

// Elementos del DOM
const btnStart = document.getElementById("btn-start");
const btnStop = document.getElementById("btn-stop");
const btnManual = document.getElementById("btn-manual");
const manualInput = document.getElementById("manual-code");
const resultCard = document.getElementById("result-card");
const statusIcon = document.getElementById("status-icon");
const statusTitle = document.getElementById("status-title");
const userName = document.getElementById("user-name");
const userRole = document.getElementById("user-role");
const scannedCodeEl = document.getElementById("scanned-code");
const accessLogs = document.getElementById("access-logs");

// Síntesis de sonido (Solo para acceso concedido o denegado)
function playBeep(success) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.type = success ? "sine" : "sawtooth";
    osc.frequency.value = success ? 880 : 220;
    gain.gain.setValueAtTime(0.1, ctx.currentTime);

    osc.start();
    osc.stop(ctx.currentTime + (success ? 0.15 : 0.35));
}

// Guardar intento de acceso en Firestore
async function guardarRegistroEnFirestore(nombre, codigo, estado, autorizado, extras = {}) {
    try {
        await registrosRef.add({
            codigo: codigo,
            nombre: nombre,
            especialidad: extras.especialidad || "",
            horario: extras.horario || "",
            estado: estado,
            autorizado: autorizado,
            fechaHora: firebase.firestore.FieldValue.serverTimestamp()
        });
    } catch (error) {
        console.error("Error al guardar registro en Firestore:", error);
    }
}

// Escuchar en tiempo real los últimos 15 accesos desde Firestore
function suscribirRegistrosRecientes() {
    registrosRef
        .orderBy("fechaHora", "desc")
        .limit(15)
        .onSnapshot((snapshot) => {
            accessLogs.innerHTML = "";
            snapshot.forEach((doc) => {
                const data = doc.data();
                const li = document.createElement("li");
                const hora = data.fechaHora
                    ? data.fechaHora.toDate().toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                        second: "2-digit"
                    })
                    : "Guardando...";

                li.innerHTML = `
                    <span><strong>${data.nombre || "Desconocido"}</strong> (${data.codigo})</span>
                    <span class="${data.autorizado ? "log-ok" : "log-fail"}">
                        ${data.autorizado ? "PERMITIDO" : "DENEGADO"} - ${hora}
                    </span>
                `;
                accessLogs.appendChild(li);
            });
        }, (error) => {
            console.error("Error al leer registros en tiempo real:", error);
        });
}

// Mostrar resultado en pantalla (sonido opcional: true, false o null para silencio)
function mostrarResultado({ autorizado, sonido = null, icon, titulo, linea1, linea2, codigo }) {
    resultCard.classList.remove("hidden", "granted", "denied");
    resultCard.classList.add(autorizado ? "granted" : "denied");
    statusIcon.textContent = icon;
    statusTitle.textContent = titulo;
    userName.textContent = linea1;
    userRole.textContent = linea2;
    scannedCodeEl.textContent = `Código: ${codigo}`;

    if (sonido === true || sonido === false) {
        playBeep(sonido);
    }
}

// Buscar documento por ID en "doctores" (y respaldo por campo "cod")
async function autenticarCredencial(codigo, { aplicarDescanso = false } = {}) {
    const cleanCode = codigo.trim();
    if (!cleanCode) return;

    const ahora = Date.now();
    if (aplicarDescanso) {
        if (ahora < cooldownUntil) {
            return;
        }
        cooldownUntil = ahora + DESCANSO_ESCANEO_MS;
    }

    mostrarResultado({
        autorizado: false,
        sonido: null,
        icon: "⏳",
        titulo: "BUSCANDO DOCTOR...",
        linea1: "Consultando colección doctores",
        linea2: "Espere un momento",
        codigo: cleanCode
    });

    try {
        // 1. Buscar directamente por ID de documento (ej. doctores/FFD-MED-CIR)
        let docSnap = await doctoresRef.doc(cleanCode).get();

        // 2. Respaldo: buscar por campo "cod" si no coincide el ID exacto
        if (!docSnap.exists) {
            const querySnap = await doctoresRef
                .where("cod", "==", cleanCode)
                .limit(1)
                .get();
            if (!querySnap.empty) {
                docSnap = querySnap.docs[0];
            }
        }

        if (docSnap.exists) {
            const doctor = docSnap.data();
            const codigoDoc = doctor.cod || docSnap.id;
            const nombre = doctor.nombre || "Sin nombre";
            const especialidad = doctor.especialidad || "Sin especialidad";
            const horario = doctor.horario || "Sin horario";

            mostrarResultado({
                autorizado: true,
                sonido: true,
                icon: "✅",
                titulo: "DOCTOR AUTENTICADO",
                linea1: `${nombre} — ${especialidad}`,
                linea2: `Horario: ${horario}`,
                codigo: codigoDoc
            });

            await guardarRegistroEnFirestore(nombre, codigoDoc, "PERMITIDO", true, {
                especialidad,
                horario
            });
        } else {
            mostrarResultado({
                autorizado: false,
                sonido: false,
                icon: "❌",
                titulo: "NO ENCONTRADO",
                linea1: "No existe un documento con este código en doctores",
                linea2: "Verifique el código de barras",
                codigo: cleanCode
            });

            await guardarRegistroEnFirestore("Desconocido", cleanCode, "NO_ENCONTRADO", false);
        }
    } catch (error) {
        console.error("Error al consultar doctores:", error);
        mostrarResultado({
            autorizado: false,
            sonido: null,
            icon: "⚠️",
            titulo: "ERROR DE CONEXIÓN",
            linea1: "No se pudo consultar Firestore",
            linea2: "Revise su red o reglas de seguridad",
            codigo: cleanCode
        });
    }
}

// Iniciar Cámara
btnStart.addEventListener("click", () => {
    html5QrcodeScanner = new Html5Qrcode("reader");

    const config = {
        fps: 10,
        qrbox: { width: 280, height: 120 },
        formatsToSupport: [
            Html5QrcodeSupportedFormats.CODE_128,
            Html5QrcodeSupportedFormats.CODE_39,
            Html5QrcodeSupportedFormats.EAN_13,
            Html5QrcodeSupportedFormats.EAN_8,
            Html5QrcodeSupportedFormats.QR_CODE
        ]
    };

    html5QrcodeScanner.start(
        { facingMode: "environment" },
        config,
        (decodedText) => {
            autenticarCredencial(decodedText, { aplicarDescanso: true });
        },
        () => {
            // Ignorar frames sin código detectado
        }
    ).then(() => {
        isScanning = true;
        cooldownUntil = 0;
        btnStart.disabled = true;
        btnStop.disabled = false;
    }).catch((err) => {
        alert("No se pudo acceder a la cámara. Asegúrate de dar permisos y usar HTTPS o localhost.\nError: " + err);
    });
});

// Detener Cámara
btnStop.addEventListener("click", () => {
    if (html5QrcodeScanner && isScanning) {
        html5QrcodeScanner.stop().then(() => {
            html5QrcodeScanner.clear();
            isScanning = false;
            cooldownUntil = 0;
            btnStart.disabled = false;
            btnStop.disabled = true;
        });
    }
});

// Verificación manual
btnManual.addEventListener("click", () => {
    if (manualInput.value.trim() !== "") {
        autenticarCredencial(manualInput.value);
        manualInput.value = "";
    }
});

manualInput.addEventListener("keypress", (e) => {
    if (e.key === "Enter") btnManual.click();
});

// Iniciar escucha de registros al cargar la página
suscribirRegistrosRecientes();
