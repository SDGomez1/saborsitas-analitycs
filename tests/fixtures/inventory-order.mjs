export const sampleItems = [
  ['Cajita Navideña Sabrositas', 'SI', 3, 33000, 99000],
  ['La Diva', 'NO', 3, 7700, 23100],
  ['La tóxica', 'NO', 8, 7700, 61600],
  ['La Patrona', 'NO', 10, 7700, 77000],
  ['La Churra', 'NO', 4, 5600, 22400],
  ['La Difícil', 'NO', 3, 5600, 16800],
  ['La infiel', 'NO', 5, 5600, 28000],
  ['La soltera', 'NO', 3, 5600, 16800],
  ['La sumisa', 'NO', 3, 5600, 16800],
  ['La Coqueta', 'NO', 1, 5600, 5600],
  ['La sexy', 'NO', 3, 5600, 16800],
  ['La picante', 'NO', 5, 5600, 28000],
  ['La Gomela', 'NO', 3, 5600, 16800],
  ['La Consentida', 'NO', 3, 4400, 13200],
  ['La fácil', 'NO', 3, 4400, 13200]
];

export const sampleHtml = `<div class="a3s aiL msg-3251252771141753318"><div><table><tbody>
<tr><td></td><td><center><img src="https://example.test/logo.png"><button>Download</button></center>Tu pedido esta confirmado!</td><td></td></tr>
<tr><td></td><td>Hola UNIVERSIDAD NACIONAL,<br><br>Gracias por tu pedido !<br><br>Tu pedido n°38622 se ha confirmado en 02/12/2026 22:14.<br><br>Estamos procesando tu pedido. Te enviaremos un correo cuando esté listo para su entrega en nuetras instalaciones el día de mañana entre la 1:00 PM y las 4:00 PM<br><br>Hasta pronto en Sabrositas las arepas cuadradas.</td><td></td></tr>
<tr><td></td><td><div>Detalles del pedido</div>
<table><tbody><tr><td width="49%"><b>MÉTODO DE PAGO</b></td><td width="2%"></td><td><b>MÉTODO DE ENVÍO</b></td></tr></tbody></table>
<table><tbody><tr><td>OFFLINE</td><td></td><td>Recoger en la empresa</td></tr></tbody></table><br><hr><br>
${sampleItems.map(([name, options, quantity, unit, total]) => `<table class="m_-3251252771141753318order-small"><tbody><tr align="left"><td><img src="https://example.test/product.png"></td><td width="5px"></td><td><b>${name}</b><br><br class="m_-3251252771141753318brorder">Opciones: ${options}<br><br class="m_-3251252771141753318brorder"><table><tbody><tr><td class="m_-3251252771141753318order-small">x${quantity}${quantity === 1 ? ' ' : ` ($ ${unit}.00)`}</td><td class="m_-3251252771141753318order-small"><strike></strike> $ ${total}.00 </td></tr></tbody></table></td></tr></tbody></table><br><hr><br>`).join('')}
<table><tbody><tr><td></td><td>Total parcial</td><td><b>$ 455100.00</b></td><td></td></tr></tbody></table>
<table><tbody><tr><td></td><td>Envío</td><td><b>Gratis </b></td><td></td></tr></tbody></table>
<table><tbody><tr><td></td><td>Impuesto (Excl)</td><td><b>$ 0.00 </b></td><td></td></tr></tbody></table>
<table><tbody><tr><td></td><td>Total</td><td><b>$ 455100.00 </b></td><td></td></tr></tbody></table>
</td><td></td></tr><tr><td></td><td>¿Alguna pregunta?<br>Envíanos un correo: <a href="mailto:arepasabrositas@gmail.com">arepasabrositas@gmail.com</a> o llama: +573011345076</td><td></td></tr>
</tbody></table></div></div>`;

export function sampleMessage(html = sampleHtml, number = '38622') {
  return {payload:{
    mimeType:'multipart/alternative',
    headers:[{name:'From', value:'Sabrositas <noreply@mailer.ww-api.com>'}, {name:'Subject', value:`Sabrositas las arepas cuadradas Confirmación de pedido n°${number}`}],
    parts:[{mimeType:'text/plain', body:{size:4, data:'dGVzdA'}}, {mimeType:'text/html', body:{size:Buffer.byteLength(html), data:Buffer.from(html).toString('base64url')}}]
  }};
}
