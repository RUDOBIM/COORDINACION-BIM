import { SAMPLE_HVAC_XML, SAMPLE_ARC_MEP_XML } from './defaultClashData';

/**
 * Realistic Navisworks XML for Version 1 (Milestone: Initial Clash Detection - Rev A)
 * 48 clashes total, mostly Active / New, high severity.
 */
export const SAMPLE_VERSION_1_XML = SAMPLE_HVAC_XML;

/**
 * Realistic Navisworks XML for Version 2 (Milestone: Week 2 Coordination Sprint - Rev B)
 * Same project suite, but with:
 * - 18 clashes resolved
 * - 5 clashes reviewed with engineer comments
 * - 3 brand new clashes introduced due to duct rerouting
 * - Remaining persistent clashes
 */
export const SAMPLE_VERSION_2_XML = `<?xml version="1.0" encoding="UTF-8" ?>
<exchange xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" units="m" filename="" filepath="">
  <batchtest name="Report_RevB" internal_name="Report_RevB" units="m">
    <clashtests>
      <clashtest name="HVAC vs Agua Purificada" test_type="hard" status="old" tolerance="0.001" merge_composites="1">
        <linkage mode="none"/>
        <rules/>
        <summary total="33" new="3" active="5" reviewed="5" approved="2" resolved="18">
          <testtype>Hard</testtype>
          <teststatus>Old</teststatus>
        </summary>
        <clashresults>
          <!-- Persistent Active from V1 -->
          <clashresult name="Conflicto2" guid="5d5ea477-431f-499c-bd81-5541c99442be" href="HVAC vs Agua Purificada_files/cd000001.jpg" status="reviewed" distance="-0.018">
            <description>Hard (Rerouted 18mm)</description>
            <resultstatus>Reviewed</resultstatus>
            <clashpoint>
              <pos3f x="17.153" y="-25.879" z="3.681"/>
            </clashpoint>
            <gridlocation>3d-Dd : S_Planta Baja</gridlocation>
            <assignedto>Ing. M. Torres (HVAC)</assignedto>
            <createddate>
              <date year="2026" month="2" day="22" hour="10" minute="22" second="26"/>
            </createddate>
            <comments>
              <comment status="reviewed" date="1771960000" author="Ing. M. Torres">
                <date year="2026" month="2" day="25" hour="14" minute="10" second="00"/>
                <user>Ing. M. Torres</user>
                <body>Se ajustó la cota de fondo de ducto a +3.68m, pendiente revisión final por sanitario.</body>
              </comment>
            </comments>
            <clashobjects>
              <clashobject>
                <objectattribute><name>Element ID</name><value>995933</value></objectattribute>
                <layer>M_Planta Baja</layer>
                <smarttags>
                  <smarttag><name>Item Name</name><value>Rectangular Duct</value></smarttag>
                  <smarttag><name>Item Type</name><value>Solid</value></smarttag>
                </smarttags>
              </clashobject>
              <clashobject>
                <objectattribute><name>Element ID</name><value>3626228</value></objectattribute>
                <layer>AP_Planta Baja</layer>
                <smarttags>
                  <smarttag><name>Item Name</name><value>Stainless Steel</value></smarttag>
                  <smarttag><name>Item Type</name><value>Solid</value></smarttag>
                </smarttags>
              </clashobject>
            </clashobjects>
          </clashresult>

          <!-- Resolved in V2 (was Active in V1) -->
          <clashresult name="Conflicto9" guid="58f077da-6418-4f0a-bc4c-30352468669c" href="HVAC vs Agua Purificada_files/cd000002.jpg" status="resolved" distance="0.000">
            <description>Hard</description>
            <resultstatus>Resolved</resultstatus>
            <clashpoint>
              <pos3f x="16.592" y="-25.879" z="3.681"/>
            </clashpoint>
            <gridlocation>3d-Dd : S_Planta Baja</gridlocation>
            <approvedby>Coord. BIM R. Jordan</approvedby>
            <createddate>
              <date year="2026" month="2" day="22" hour="10" minute="22" second="26"/>
            </createddate>
            <clashobjects>
              <clashobject>
                <objectattribute><name>Element ID</name><value>995933</value></objectattribute>
                <layer>M_Planta Baja</layer>
                <smarttags>
                  <smarttag><name>Item Name</name><value>Rectangular Duct</value></smarttag>
                </smarttags>
              </clashobject>
              <clashobject>
                <objectattribute><name>Element ID</name><value>3626233</value></objectattribute>
                <layer>AP_Planta Baja</layer>
                <smarttags>
                  <smarttag><name>Item Name</name><value>Stainless Steel</value></smarttag>
                </smarttags>
              </clashobject>
            </clashobjects>
          </clashresult>

          <!-- Brand NEW Clash in V2 (Created during duct rerouting) -->
          <clashresult name="Conflicto_V2_01" guid="a1b2c3d4-e5f6-7890-abcd-ef1234567890" href="HVAC vs Agua Purificada_files/cd000010.jpg" status="new" distance="-0.045">
            <description>Hard - Nuevo cruce por desviación de ducto</description>
            <resultstatus>New</resultstatus>
            <clashpoint>
              <pos3f x="18.250" y="-26.400" z="3.820"/>
            </clashpoint>
            <gridlocation>3d-Ee : S_Planta Baja</gridlocation>
            <createddate>
              <date year="2026" month="2" day="27" hour="16" minute="45" second="12"/>
            </createddate>
            <clashobjects>
              <clashobject>
                <objectattribute><name>Element ID</name><value>996120</value></objectattribute>
                <layer>M_Planta Baja</layer>
                <smarttags>
                  <smarttag><name>Item Name</name><value>Duct Transition 500x300</value></smarttag>
                </smarttags>
              </clashobject>
              <clashobject>
                <objectattribute><name>Element ID</name><value>3626400</value></objectattribute>
                <layer>AP_Planta Baja</layer>
                <smarttags>
                  <smarttag><name>Item Name</name><value>Pipe Fitting Tee SS 50mm</value></smarttag>
                </smarttags>
              </clashobject>
            </clashobjects>
          </clashresult>

          <!-- Another Brand NEW Clash in V2 -->
          <clashresult name="Conflicto_V2_02" guid="b2c3d4e5-f6a7-8901-bcde-f12345678901" href="HVAC vs Agua Purificada_files/cd000011.jpg" status="new" distance="-0.012">
            <description>Hard - Soportería en interferencia con purificada</description>
            <resultstatus>New</resultstatus>
            <clashpoint>
              <pos3f x="19.100" y="-24.800" z="3.900"/>
            </clashpoint>
            <gridlocation>3d-Ff : S_Planta Baja</gridlocation>
            <createddate>
              <date year="2026" month="2" day="27" hour="16" minute="50" second="00"/>
            </createddate>
            <clashobjects>
              <clashobject>
                <objectattribute><name>Element ID</name><value>996150</value></objectattribute>
                <layer>M_Planta Baja</layer>
                <smarttags>
                  <smarttag><name>Item Name</name><value>Unistrut Support Trapeze</value></smarttag>
                </smarttags>
              </clashobject>
              <clashobject>
                <objectattribute><name>Element ID</name><value>3626410</value></objectattribute>
                <layer>AP_Planta Baja</layer>
                <smarttags>
                  <smarttag><name>Item Name</name><value>Stainless Steel Pipe 25mm</value></smarttag>
                </smarttags>
              </clashobject>
            </clashobjects>
          </clashresult>

          <!-- Resolved Clash 13 -->
          <clashresult name="Conflicto13" guid="cd8bf33a-6ff7-448f-8898-d14ae406f0e4" href="HVAC vs Agua Purificada_files/cd000003.jpg" status="resolved" distance="0.000">
            <description>Hard</description>
            <resultstatus>Resolved</resultstatus>
            <clashpoint><pos3f x="17.060" y="-25.879" z="3.681"/></clashpoint>
            <gridlocation>3d-Dd : S_Planta Baja</gridlocation>
            <clashobjects>
              <clashobject><objectattribute><name>Element ID</name><value>995933</value></objectattribute><layer>M_Planta Baja</layer></clashobject>
              <clashobject><objectattribute><name>Element ID</name><value>3626239</value></objectattribute><layer>AP_Planta Baja</layer></clashobject>
            </clashobjects>
          </clashresult>

          <!-- Approved Clash 16 -->
          <clashresult name="Conflicto16" guid="70bfe1fa-e984-4861-8ff6-3023028263f3" href="HVAC vs Agua Purificada_files/cd000004.jpg" status="approved" distance="-0.005">
            <description>Hard - Tolerancia aceptada en paso de muro</description>
            <resultstatus>Approved</resultstatus>
            <approvedby>Coord. BIM R. Jordan</approvedby>
            <clashpoint><pos3f x="17.203" y="-25.879" z="3.681"/></clashpoint>
            <gridlocation>3d-Dd : S_Planta Baja</gridlocation>
            <clashobjects>
              <clashobject><objectattribute><name>Element ID</name><value>995933</value></objectattribute><layer>M_Planta Baja</layer></clashobject>
              <clashobject><objectattribute><name>Element ID</name><value>3626244</value></objectattribute><layer>AP_Planta Baja</layer></clashobject>
            </clashobjects>
          </clashresult>
        </clashresults>
      </clashtest>

      <!-- Suite 2: ARC vs MEP Rev B (Improved resolution) -->
      <clashtest name="ARC vs MEP - Arquitectura vs Instalaciones" test_type="hard" status="active" tolerance="0.015" merge_composites="1">
        <summary total="14" new="1" active="3" reviewed="2" approved="3" resolved="5">
          <testtype>Hard</testtype>
          <teststatus>Active</teststatus>
        </summary>
        <clashresults>
          <clashresult guid="00112233-4455-6677-8899-aabbccddeeff" name="Clash01" status="resolved" distance="0.000">
            <clashpoint><pos3f x="12.450" y="-8.320" z="4.120"/></clashpoint>
            <gridlocation>Grid B-4 : Level 02</gridlocation>
            <item1 layer="A-WALL" guid="11223344-5566-7788-99aa-bbccddeeff00">
              <path><item name="Item GUID">11223344-5566-7788-99aa-bbccddeeff00</item><item name="Element">Drywall Partition 150mm</item></path>
            </item1>
            <item2 layer="M-DUCT" guid="22334455-6677-8899-aabb-ccddeeff0011">
              <path><item name="Item GUID">22334455-6677-8899-aabb-ccddeeff0011</item><item name="Element">Supply Air Duct 600x400</item></path>
            </item2>
          </clashresult>
        </clashresults>
      </clashtest>
    </clashtests>
  </batchtest>
</exchange>`;
