import { View, Text, ScrollView, RefreshControl, ActivityIndicator, StyleSheet } from 'react-native';
import { C, Tarjeta, Titulo, Suave } from '../ui';
import { pesos, vigenciaResumen, avisoResumen, hace } from '../estado';

// Lo primero que se ve al abrir la app: cómo va el negocio ("Tu negocio hoy"), solo números.
// Solo aparece si el usuario activó "Ver tu negocio desde el celular" en la PC; ahí elige qué números mandar.
export default function Resumen({ estado, cargando, error, recargar }) {
  const pcs = estado?.pcs || [];
  // Una PC entra si mandó al menos uno de los datos que dibujamos (o documentos pendientes).
  const CLAVES = ['mensajesHoy', 'turnosHoy', 'ingresosMes', 'gastosMes', 'teDeben', 'debes', 'clientes', 'documentosPendientes'];
  const conResumen = pcs.filter((p) => p.resumen && CLAVES.some((k) => p.resumen[k] !== undefined && p.resumen[k] !== null));
  return (
    <ScrollView contentContainerStyle={s.contenido} refreshControl={<RefreshControl refreshing={cargando} onRefresh={recargar} tintColor={C.verde} />}>
      <Titulo>Hoy</Titulo>
      <Suave estilo={{ marginBottom: 18 }}>Cómo viene tu negocio. Solo números: nunca ves ni se envían nombres, chats ni documentos de tus clientes.</Suave>

      {!!error && <Tarjeta borde={C.rojo} estilo={{ marginBottom: 14 }}><Text style={{ color: C.rojo }}>{error}</Text></Tarjeta>}
      {!estado && !error && <ActivityIndicator color={C.verde} style={{ marginTop: 30 }} />}

      {estado && conResumen.length === 0 && (
        <Tarjeta>
          <Text style={s.vacioTitulo}>Todavía no hay datos para mostrar</Text>
          <Suave estilo={{ marginTop: 6 }}>Activá “Ver tu negocio desde el celular” en Akira (PC) → Inicio. Es opcional y lo podés apagar cuando quieras.</Suave>
        </Tarjeta>
      )}

      {conResumen.map((pc) => {
        const ahora = new Date(estado?.ahora || Date.now());
        const rs = pc.resumen;
        const vig = vigenciaResumen(rs, pc.resumenEn, ahora);
        const aviso = avisoResumen(vig, pc.resumenEn, ahora);
        // Un número "de hoy" o "del mes" que ya es de otro día o mes se muestra como "—" (no se inventa ni se deja el viejo).
        const vHoy = (v) => (vig.conocido && !vig.esDeHoy ? '—' : v);
        const vMes = (v) => (vig.conocido && !vig.esDelMes ? '—' : v);
        const resultado = (rs.ingresosMes || 0) - (rs.gastosMes || 0);
        // Misma tarjeta "Tu negocio hoy" de la web. Solo se muestra lo que llegó (el usuario elige qué ver).
        const tarjetas = [
          [['mensajesHoy'], '💬', 'Mensajes hoy', vHoy(String(rs.mensajesHoy)), C.verde],
          [['turnosHoy'], '📅', 'Turnos hoy', vHoy(String(rs.turnosHoy)), C.azul],
          [['ingresosMes'], '📈', 'Ingresos del mes', vMes(pesos(rs.ingresosMes)), '#34d399'],
          [['gastosMes'], '📉', 'Gastos del mes', vMes(pesos(rs.gastosMes)), C.rojo],
          [['ingresosMes', 'gastosMes'], '🧮', 'Resultado del mes', vMes(`${resultado < 0 ? '-' : ''}${pesos(Math.abs(resultado))}`), resultado >= 0 ? '#34d399' : C.rojo],
          [['teDeben'], '🤝', 'Te deben', pesos(rs.teDeben), C.ambar],
          [['debes'], '🚚', 'Debés', pesos(rs.debes), C.rojo],
          [['clientes'], '👥', 'Clientes', String(rs.clientes), '#e5e7eb'],
        ].filter(([claves]) => claves.every((k) => rs[k] !== undefined && rs[k] !== null));
        return (
        <Tarjeta key={pc.deviceId} estilo={{ marginBottom: 18 }}>
          <View style={s.cabecera}>
            <Text style={s.cabeceraTitulo}>📱  Tu negocio hoy</Text>
            <Text style={s.cabeceraSuave}>Actualizado {hace(pc.resumenEn)}{pcs.length > 1 && pc.nombre ? ` · ${pc.nombre}` : ''}</Text>
          </View>
          {tarjetas.length > 0 && (
            <View style={s.grilla}>
              {tarjetas.map(([, icono, titulo, valor, color]) => (
                <View key={titulo} style={s.celda}>
                  <View style={s.cuadro}>
                    <Text style={s.etiqueta} numberOfLines={1}>{icono}  {titulo}</Text>
                    <Text style={[s.valor, { color }]} numberOfLines={1} adjustsFontSizeToFit>{valor}</Text>
                  </View>
                </View>
              ))}
            </View>
          )}
          {tarjetas.length === 0 && rs.documentosPendientes === 0 && <Suave>No tenés documentos sin revisar.</Suave>}
          {aviso && <Text style={s.aviso}>{aviso}</Text>}
          {rs.documentosPendientes > 0 && <Text style={s.aviso}>📄  Tenés {rs.documentosPendientes} documento(s) sin revisar en la app.</Text>}
          <Text style={s.nota}>Son solo números que tu PC envía mientras tenga activado "Ver tu negocio desde el celular". Podés apagarlo cuando quieras desde el Dashboard de la app y se borra de acá.</Text>
        </Tarjeta>
        );
      })}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  contenido: { padding: 20, paddingBottom: 40 },
  vacioTitulo: { color: C.texto, fontSize: 16, fontWeight: '700' },
  cabecera: { marginBottom: 12 },
  cabeceraTitulo: { color: C.texto, fontSize: 15, fontWeight: '700' },
  cabeceraSuave: { color: C.apagado, fontSize: 11, marginTop: 3 },
  grilla: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4 },
  celda: { width: '50%', padding: 4 },
  cuadro: { borderWidth: 1, borderColor: C.borde, borderRadius: 10, padding: 10 },
  etiqueta: { color: C.suave, fontSize: 11 },
  valor: { fontSize: 18, fontWeight: '800', marginTop: 4 },
  aviso: { color: C.ambar, fontSize: 12, fontWeight: '600', marginTop: 12 },
  nota: { color: C.apagado, fontSize: 11, lineHeight: 16, marginTop: 12 },
});
