import { Heart, Shield, Clock } from "lucide-react";

const values = [
  {
    icon: Heart,
    title: "Ascolto autentico",
    text: "Ogni storia è unica. Il primo passo è sentirsi compresi senza giudizio.",
  },
  {
    icon: Shield,
    title: "Riservatezza totale",
    text: "Il segreto professionale è il fondamento di ogni relazione terapeutica.",
  },
  {
    icon: Clock,
    title: "Tempi rispettati",
    text: "Nessuna fretta. Si procede al ritmo giusto per ogni persona.",
  },
];

export default function About() {
  return (
    <section id="about" className="py-24 md:py-32 bg-clay-50">
      <div className="max-w-6xl mx-auto px-6 lg:px-8">
        <div className="grid md:grid-cols-2 gap-16 items-center">
          <div className="reveal relative">
            <div className="absolute -top-6 -left-6 w-40 h-40 bg-sage-100 rounded-2xl -z-10" />
            <img
              src={`${import.meta.env.BASE_URL}images/ritratto.jpg`}
              alt="Dr.ssa Jerarda Damaris Ceglia"
              draggable={false}
              onDragStart={(event) => event.preventDefault()}
              onContextMenu={(event) => event.preventDefault()}
              className="portrait-protected rounded-2xl shadow-xl w-full object-cover"
            />
          </div>

          <div className="reveal">
            <p className="text-sm tracking-wider-2 uppercase text-sage-600 mb-4">
              La terapeuta
            </p>
            <h2 className="text-4xl md:text-5xl text-stone-800 font-light leading-tight mb-6">
              Dr.ssa Jerarda Damaris Ceglia
            </h2>
            <p className="text-stone-600 leading-relaxed mb-5">
              Psicologa e psicoterapeuta, mi sono laureata all'Università
              degli Studi della Campania <em>Luigi Vanvitelli</em>, a Caserta, dove mi
              sono poi specializzata presso la Scuola Quadriennale di
              Specializzazione in Psicoterapia Comportamentale e Cognitiva (CSP).
              Negli anni ho maturato esperienza clinica in strutture pubbliche e
              private, accompagnando adulti, coppie e adolescenti.
            </p>
            <p className="text-stone-600 leading-relaxed mb-8">
              Credo che la psicoterapia sia prima di tutto un incontro umano.
              Il mio impegno è offrire uno spazio accogliente dove poter
              esplorare pensieri ed emozioni, ritrovare chiarezza e costruire
              cambiamenti autentici e duraturi.
            </p>

            <div className="space-y-5">
              {values.map((v) => (
                <div key={v.title} className="flex gap-4">
                  <span className="flex-shrink-0 flex items-center justify-center w-11 h-11 rounded-full bg-sage-50 text-sage-600 border border-sage-200">
                    <v.icon className="w-5 h-5" strokeWidth={1.5} />
                  </span>
                  <div>
                    <h3 className="text-lg text-stone-800 font-medium">
                      {v.title}
                    </h3>
                    <p className="text-sm text-stone-600 leading-relaxed">
                      {v.text}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
