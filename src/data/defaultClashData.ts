export const SAMPLE_HVAC_XML = `<?xml version="1.0" encoding="UTF-8" ?>
<exchange xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" units="m" filename="" filepath="">
  <batchtest name="Report" internal_name="Report" units="m">
    <clashtests>
      <clashtest name="HVAC vs Agua Purificada" test_type="hard" status="old" tolerance="0.001" merge_composites="1">
        <linkage mode="none"/>
        <rules/>
        <summary total="48" new="0" active="9" reviewed="0" approved="0" resolved="39">
          <testtype>Hard</testtype>
          <teststatus>Old</teststatus>
        </summary>
        <clashresults>
          <clashresult name="Conflicto2" guid="5d5ea477-431f-499c-bd81-5541c99442be" href="HVAC vs Agua Purificada_files/cd000001.jpg" status="active" distance="-0.036">
            <description>Hard</description>
            <resultstatus>Active</resultstatus>
            <clashpoint>
              <pos3f x="17.153" y="-25.879" z="3.681"/>
            </clashpoint>
            <gridlocation>3d-Dd : S_Planta Baja</gridlocation>
            <createddate>
              <date year="2026" month="2" day="22" hour="10" minute="22" second="26"/>
            </createddate>
            <clashobjects>
              <clashobject>
                <objectattribute>
                  <name>Element ID</name>
                  <value>995933</value>
                </objectattribute>
                <layer>M_Planta Baja</layer>
                <smarttags>
                  <smarttag>
                    <name>Item Name</name>
                    <value>Rectangular Duct</value>
                  </smarttag>
                  <smarttag>
                    <name>Item Type</name>
                    <value>Solid</value>
                  </smarttag>
                </smarttags>
              </clashobject>
              <clashobject>
                <objectattribute>
                  <name>Element ID</name>
                  <value>3626228</value>
                </objectattribute>
                <layer>AP_Planta Baja</layer>
                <smarttags>
                  <smarttag>
                    <name>Item Name</name>
                    <value>Stainless Steel</value>
                  </smarttag>
                  <smarttag>
                    <name>Item Type</name>
                    <value>Solid</value>
                  </smarttag>
                </smarttags>
              </clashobject>
            </clashobjects>
          </clashresult>
          <clashresult name="Conflicto9" guid="58f077da-6418-4f0a-bc4c-30352468669c" href="HVAC vs Agua Purificada_files/cd000002.jpg" status="active" distance="-0.029">
            <description>Hard</description>
            <resultstatus>Active</resultstatus>
            <clashpoint>
              <pos3f x="12.747" y="-14.081" z="7.866"/>
            </clashpoint>
            <gridlocation>4d-Bd : S_Planta Alta</gridlocation>
            <createddate>
              <date year="2026" month="2" day="22" hour="10" minute="22" second="26"/>
            </createddate>
            <clashobjects>
              <clashobject>
                <objectattribute>
                  <name>Element ID</name>
                  <value>1042496</value>
                </objectattribute>
                <layer>M_Planta Alta</layer>
                <smarttags>
                  <smarttag>
                    <name>Item Name</name>
                    <value>Rectangular Duct</value>
                  </smarttag>
                  <smarttag>
                    <name>Item Type</name>
                    <value>Solid</value>
                  </smarttag>
                </smarttags>
              </clashobject>
              <clashobject>
                <objectattribute>
                  <name>Element ID</name>
                  <value>3626603</value>
                </objectattribute>
                <layer>AP_Planta Alta</layer>
                <smarttags>
                  <smarttag>
                    <name>Item Name</name>
                    <value>Stainless Steel</value>
                  </smarttag>
                  <smarttag>
                    <name>Item Type</name>
                    <value>Solid</value>
                  </smarttag>
                </smarttags>
              </clashobject>
            </clashobjects>
          </clashresult>
          <clashresult name="Conflicto14" guid="71a112eb-0c28-48ac-af8c-914e1020cd55" href="HVAC vs Agua Purificada_files/cd000003.jpg" status="active" distance="-0.022">
            <description>Hard</description>
            <resultstatus>Active</resultstatus>
            <clashpoint>
              <pos3f x="10.945" y="-14.077" z="7.884"/>
            </clashpoint>
            <gridlocation>4d-Bd : S_Planta Alta</gridlocation>
            <createddate>
              <date year="2026" month="2" day="22" hour="10" minute="22" second="26"/>
            </createddate>
            <clashobjects>
              <clashobject>
                <objectattribute>
                  <name>Element ID</name>
                  <value>1259319</value>
                </objectattribute>
                <layer>M_Planta Alta</layer>
                <smarttags>
                  <smarttag>
                    <name>Item Name</name>
                    <value>Rectangular Duct</value>
                  </smarttag>
                  <smarttag>
                    <name>Item Type</name>
                    <value>Solid</value>
                  </smarttag>
                </smarttags>
              </clashobject>
              <clashobject>
                <objectattribute>
                  <name>Element ID</name>
                  <value>3626603</value>
                </objectattribute>
                <layer>AP_Planta Alta</layer>
                <smarttags>
                  <smarttag>
                    <name>Item Name</name>
                    <value>Stainless Steel</value>
                  </smarttag>
                  <smarttag>
                    <name>Item Type</name>
                    <value>Solid</value>
                  </smarttag>
                </smarttags>
              </clashobject>
            </clashobjects>
          </clashresult>
          <clashresult name="Clash3" guid="c7c2c5a4-1626-4fa2-a71c-fbfb5caa15df" href="HVAC vs Agua Purificada_files/cd000004.jpg" status="active" distance="-0.021">
            <description>Hard</description>
            <resultstatus>Active</resultstatus>
            <clashpoint>
              <pos3f x="30.855" y="-23.783" z="7.942"/>
            </clashpoint>
            <gridlocation>2d-Dd : S_Planta Alta</gridlocation>
            <createddate>
              <date year="2026" month="2" day="23" hour="20" minute="38" second="4"/>
            </createddate>
            <clashobjects>
              <clashobject>
                <objectattribute>
                  <name>Element ID</name>
                  <value>1302776</value>
                </objectattribute>
                <layer>M_N.P.T. ± 0.00</layer>
                <smarttags>
                  <smarttag>
                    <name>Item Name</name>
                    <value>Standard</value>
                  </smarttag>
                  <smarttag>
                    <name>Item Type</name>
                    <value>Solid</value>
                  </smarttag>
                </smarttags>
              </clashobject>
              <clashobject>
                <objectattribute>
                  <name>Element ID</name>
                  <value>3626996</value>
                </objectattribute>
                <layer>AP_Planta Alta</layer>
                <smarttags>
                  <smarttag>
                    <name>Item Name</name>
                    <value>Stainless Steel</value>
                  </smarttag>
                  <smarttag>
                    <name>Item Type</name>
                    <value>Solid</value>
                  </smarttag>
                </smarttags>
              </clashobject>
            </clashobjects>
          </clashresult>
          <clashresult name="Clash4" guid="1fa20dfc-48cb-4233-93e4-7b00b1fefec5" href="HVAC vs Agua Purificada_files/cd000005.jpg" status="active" distance="-0.020">
            <description>Hard</description>
            <resultstatus>Active</resultstatus>
            <clashpoint>
              <pos3f x="29.697" y="-23.783" z="7.932"/>
            </clashpoint>
            <gridlocation>2d-Dd : S_Planta Alta</gridlocation>
            <createddate>
              <date year="2026" month="2" day="23" hour="20" minute="38" second="4"/>
            </createddate>
            <clashobjects>
              <clashobject>
                <objectattribute>
                  <name>Element ID</name>
                  <value>1621491</value>
                </objectattribute>
                <layer>M_N.P.T. ± 0.00</layer>
                <smarttags>
                  <smarttag>
                    <name>Item Name</name>
                    <value>Standard</value>
                  </smarttag>
                  <smarttag>
                    <name>Item Type</name>
                    <value>Solid</value>
                  </smarttag>
                </smarttags>
              </clashobject>
              <clashobject>
                <objectattribute>
                  <name>Element ID</name>
                  <value>3626996</value>
                </objectattribute>
                <layer>AP_Planta Alta</layer>
                <smarttags>
                  <smarttag>
                    <name>Item Name</name>
                    <value>Stainless Steel</value>
                  </smarttag>
                  <smarttag>
                    <name>Item Type</name>
                    <value>Solid</value>
                  </smarttag>
                </smarttags>
              </clashobject>
            </clashobjects>
          </clashresult>
          <clashresult name="Clash5" guid="d6f90021-ef88-4abf-bf36-04ba0e84c045" href="HVAC vs Agua Purificada_files/cd000006.jpg" status="active" distance="-0.013">
            <description>Hard</description>
            <resultstatus>Active</resultstatus>
            <clashpoint>
              <pos3f x="19.405" y="-23.794" z="7.809"/>
            </clashpoint>
            <gridlocation>3d-Dd : S_Planta Alta</gridlocation>
            <createddate>
              <date year="2026" month="2" day="23" hour="20" minute="38" second="4"/>
            </createddate>
            <clashobjects>
              <clashobject>
                <objectattribute>
                  <name>Element ID</name>
                  <value>1300966</value>
                </objectattribute>
                <layer>M_Planta Alta</layer>
                <smarttags>
                  <smarttag>
                    <name>Item Name</name>
                    <value>Round Duct</value>
                  </smarttag>
                  <smarttag>
                    <name>Item Type</name>
                    <value>Solid</value>
                  </smarttag>
                </smarttags>
              </clashobject>
              <clashobject>
                <objectattribute>
                  <name>Element ID</name>
                  <value>3626996</value>
                </objectattribute>
                <layer>AP_Planta Alta</layer>
                <smarttags>
                  <smarttag>
                    <name>Item Name</name>
                    <value>Stainless Steel</value>
                  </smarttag>
                  <smarttag>
                    <name>Item Type</name>
                    <value>Solid</value>
                  </smarttag>
                </smarttags>
              </clashobject>
            </clashobjects>
          </clashresult>
          <clashresult name="Clash7" guid="0f387a8e-a73b-49ae-9832-aeac9a32c497" href="HVAC vs Agua Purificada_files/cd000007.jpg" status="active" distance="-0.011">
            <description>Hard</description>
            <resultstatus>Active</resultstatus>
            <clashpoint>
              <pos3f x="2.186" y="-3.755" z="3.752"/>
            </clashpoint>
            <gridlocation>5d-Xd : S_Planta Baja</gridlocation>
            <createddate>
              <date year="2026" month="2" day="23" hour="20" minute="50" second="48"/>
            </createddate>
            <clashobjects>
              <clashobject>
                <objectattribute>
                  <name>Element ID</name>
                  <value>1211623</value>
                </objectattribute>
                <layer>M_Planta Baja</layer>
                <smarttags>
                  <smarttag>
                    <name>Item Name</name>
                    <value>Round Duct</value>
                  </smarttag>
                  <smarttag>
                    <name>Item Type</name>
                    <value>Solid</value>
                  </smarttag>
                </smarttags>
              </clashobject>
              <clashobject>
                <objectattribute>
                  <name>Element ID</name>
                  <value>3610594</value>
                </objectattribute>
                <layer>AP_Planta Baja</layer>
                <smarttags>
                  <smarttag>
                    <name>Item Name</name>
                    <value>Stainless Steel</value>
                  </smarttag>
                  <smarttag>
                    <name>Item Type</name>
                    <value>Solid</value>
                  </smarttag>
                </smarttags>
              </clashobject>
            </clashobjects>
          </clashresult>
          <clashresult name="Conflicto26" guid="c2f32eeb-9395-4924-9883-b42123a9fc10" href="HVAC vs Agua Purificada_files/cd000008.jpg" status="active" distance="-0.010">
            <description>Hard</description>
            <resultstatus>Active</resultstatus>
            <clashpoint>
              <pos3f x="9.546" y="-14.080" z="7.888"/>
            </clashpoint>
            <gridlocation>4d-Bd : S_Planta Alta</gridlocation>
            <createddate>
              <date year="2026" month="2" day="22" hour="10" minute="22" second="26"/>
            </createddate>
            <clashobjects>
              <clashobject>
                <objectattribute>
                  <name>Element ID</name>
                  <value>1625051</value>
                </objectattribute>
                <layer>M_N.P.T. ± 0.00</layer>
                <smarttags>
                  <smarttag>
                    <name>Item Name</name>
                    <value>Standard</value>
                  </smarttag>
                  <smarttag>
                    <name>Item Type</name>
                    <value>Solid</value>
                  </smarttag>
                </smarttags>
              </clashobject>
              <clashobject>
                <objectattribute>
                  <name>Element ID</name>
                  <value>3626621</value>
                </objectattribute>
                <layer>AP_Planta Alta</layer>
                <smarttags>
                  <smarttag>
                    <name>Item Name</name>
                    <value>Standard</value>
                  </smarttag>
                  <smarttag>
                    <name>Item Type</name>
                    <value>Solid</value>
                  </smarttag>
                </smarttags>
              </clashobject>
            </clashobjects>
          </clashresult>
          <clashresult name="Conflicto20" guid="9f6de1fb-63b8-4be8-b93e-614899b70eb2" href="HVAC vs Agua Purificada_files/cd000009.jpg" status="active" distance="-0.008">
            <description>Hard</description>
            <resultstatus>Active</resultstatus>
            <clashpoint>
              <pos3f x="9.801" y="-14.079" z="7.896"/>
            </clashpoint>
            <gridlocation>4d-Bd : S_Planta Alta</gridlocation>
            <createddate>
              <date year="2026" month="2" day="22" hour="10" minute="22" second="26"/>
            </createddate>
            <clashobjects>
              <clashobject>
                <objectattribute>
                  <name>Element ID</name>
                  <value>1625051</value>
                </objectattribute>
                <layer>M_N.P.T. ± 0.00</layer>
                <smarttags>
                  <smarttag>
                    <name>Item Name</name>
                    <value>Standard</value>
                  </smarttag>
                  <smarttag>
                    <name>Item Type</name>
                    <value>Solid</value>
                  </smarttag>
                </smarttags>
              </clashobject>
              <clashobject>
                <objectattribute>
                  <name>Element ID</name>
                  <value>3626603</value>
                </objectattribute>
                <layer>AP_Planta Alta</layer>
                <smarttags>
                  <smarttag>
                    <name>Item Name</name>
                    <value>Stainless Steel</value>
                  </smarttag>
                  <smarttag>
                    <name>Item Type</name>
                    <value>Solid</value>
                  </smarttag>
                </smarttags>
              </clashobject>
            </clashobjects>
          </clashresult>
          <clashresult name="Conflicto1" guid="f0e2e23d-bcd9-46db-9d0e-4d69723ca906" href="HVAC vs Agua Purificada_files/cd000010.jpg" status="resolved" distance="-0.069">
            <description>Hard</description>
            <resultstatus>Resolved</resultstatus>
            <clashpoint>
              <pos3f x="33.805" y="-23.168" z="7.973"/>
            </clashpoint>
            <gridlocation>1d-Dd : S_Planta Alta</gridlocation>
            <createddate>
              <date year="2026" month="2" day="22" hour="10" minute="22" second="26"/>
            </createddate>
            <clashobjects>
              <clashobject>
                <objectattribute>
                  <name>Element ID</name>
                  <value>1276127</value>
                </objectattribute>
                <layer>M_Planta Alta</layer>
                <smarttags>
                  <smarttag>
                    <name>Item Name</name>
                    <value>Rectangular Duct</value>
                  </smarttag>
                  <smarttag>
                    <name>Item Type</name>
                    <value>Solid</value>
                  </smarttag>
                </smarttags>
              </clashobject>
              <clashobject>
                <objectattribute>
                  <name>Element ID</name>
                  <value>3626996</value>
                </objectattribute>
                <layer>AP_Planta Alta</layer>
                <smarttags>
                  <smarttag>
                    <name>Item Name</name>
                    <value>Stainless Steel</value>
                  </smarttag>
                  <smarttag>
                    <name>Item Type</name>
                    <value>Solid</value>
                  </smarttag>
                </smarttags>
              </clashobject>
            </clashobjects>
          </clashresult>
          <clashresult name="Conflicto37" guid="fecd12b5-9e4e-4f0e-baf6-b620b5a6227b" href="HVAC vs Agua Purificada_files/cd000011.jpg" status="resolved" distance="-0.067">
            <description>Hard</description>
            <resultstatus>Resolved</resultstatus>
            <clashpoint>
              <pos3f x="33.600" y="-16.320" z="3.861"/>
            </clashpoint>
            <gridlocation>1d-Cd : S_Planta Baja</gridlocation>
            <createddate>
              <date year="2026" month="2" day="22" hour="10" minute="28" second="39"/>
            </createddate>
            <clashobjects>
              <clashobject>
                <objectattribute>
                  <name>Element ID</name>
                  <value>998990</value>
                </objectattribute>
                <layer>M_Planta Baja</layer>
                <smarttags>
                  <smarttag>
                    <name>Item Name</name>
                    <value>Rectangular Duct</value>
                  </smarttag>
                  <smarttag>
                    <name>Item Type</name>
                    <value>Solid</value>
                  </smarttag>
                </smarttags>
              </clashobject>
              <clashobject>
                <objectattribute>
                  <name>Element ID</name>
                  <value>3626351</value>
                </objectattribute>
                <layer>AP_Planta Baja</layer>
                <smarttags>
                  <smarttag>
                    <name>Item Name</name>
                    <value>Stainless Steel</value>
                  </smarttag>
                  <smarttag>
                    <name>Item Type</name>
                    <value>Solid</value>
                  </smarttag>
                </smarttags>
              </clashobject>
            </clashobjects>
          </clashresult>
          <clashresult name="Conflicto38" guid="8415b3c5-bf69-4924-9699-bfb518b380aa" href="HVAC vs Agua Purificada_files/cd000012.jpg" status="resolved" distance="-0.064">
            <description>Hard</description>
            <resultstatus>Resolved</resultstatus>
            <clashpoint>
              <pos3f x="33.007" y="-16.315" z="3.853"/>
            </clashpoint>
            <gridlocation>1d-Cd : S_Planta Baja</gridlocation>
            <createddate>
              <date year="2026" month="2" day="22" hour="10" minute="28" second="39"/>
            </createddate>
            <clashobjects>
              <clashobject>
                <objectattribute>
                  <name>Element ID</name>
                  <value>998540</value>
                </objectattribute>
                <layer>M_Planta Baja</layer>
                <smarttags>
                  <smarttag>
                    <name>Item Name</name>
                    <value>Rectangular Duct</value>
                  </smarttag>
                  <smarttag>
                    <name>Item Type</name>
                    <value>Solid</value>
                  </smarttag>
                </smarttags>
              </clashobject>
              <clashobject>
                <objectattribute>
                  <name>Element ID</name>
                  <value>3626351</value>
                </objectattribute>
                <layer>AP_Planta Baja</layer>
                <smarttags>
                  <smarttag>
                    <name>Item Name</name>
                    <value>Stainless Steel</value>
                  </smarttag>
                  <smarttag>
                    <name>Item Type</name>
                    <value>Solid</value>
                  </smarttag>
                </smarttags>
              </clashobject>
            </clashobjects>
          </clashresult>
          <clashresult name="Conflicto22" guid="9a43f986-4ee9-4f2a-951b-75e7895db299" href="HVAC vs Agua Purificada_files/cd000013.jpg" status="resolved" distance="-0.056">
            <description>Hard</description>
            <resultstatus>Resolved</resultstatus>
            <clashpoint>
              <pos3f x="6.192" y="-3.732" z="3.749"/>
            </clashpoint>
            <gridlocation>4d-Xd : S_Planta Baja</gridlocation>
            <createddate>
              <date year="2026" month="2" day="22" hour="10" minute="22" second="26"/>
            </createddate>
            <clashobjects>
              <clashobject>
                <objectattribute>
                  <name>Element ID</name>
                  <value>1013107</value>
                </objectattribute>
                <layer>M_Planta Baja</layer>
                <smarttags>
                  <smarttag>
                    <name>Item Name</name>
                    <value>Rectangular Duct</value>
                  </smarttag>
                  <smarttag>
                    <name>Item Type</name>
                    <value>Solid</value>
                  </smarttag>
                </smarttags>
              </clashobject>
              <clashobject>
                <objectattribute>
                  <name>Element ID</name>
                  <value>3610594</value>
                </objectattribute>
                <layer>AP_Planta Baja</layer>
                <smarttags>
                  <smarttag>
                    <name>Item Name</name>
                    <value>Stainless Steel</value>
                  </smarttag>
                  <smarttag>
                    <name>Item Type</name>
                    <value>Solid</value>
                  </smarttag>
                </smarttags>
              </clashobject>
            </clashobjects>
          </clashresult>
          <clashresult name="Conflicto29" guid="6d1fe10c-6a84-46d2-8a19-6b44c780b36a" href="HVAC vs Agua Purificada_files/cd000014.jpg" status="resolved" distance="-0.054">
            <description>Hard</description>
            <resultstatus>Resolved</resultstatus>
            <clashpoint>
              <pos3f x="12.253" y="-25.886" z="3.750"/>
            </clashpoint>
            <gridlocation>4d-Dd : S_Planta Baja</gridlocation>
            <createddate>
              <date year="2026" month="2" day="22" hour="10" minute="22" second="26"/>
            </createddate>
            <clashobjects>
              <clashobject>
                <objectattribute>
                  <name>Element ID</name>
                  <value>941531</value>
                </objectattribute>
                <layer>M_Planta Baja</layer>
                <smarttags>
                  <smarttag>
                    <name>Item Name</name>
                    <value>Rectangular Duct</value>
                  </smarttag>
                  <smarttag>
                    <name>Item Type</name>
                    <value>Solid</value>
                  </smarttag>
                </smarttags>
              </clashobject>
              <clashobject>
                <objectattribute>
                  <name>Element ID</name>
                  <value>3626228</value>
                </objectattribute>
                <layer>AP_Planta Baja</layer>
                <smarttags>
                  <smarttag>
                    <name>Item Name</name>
                    <value>Stainless Steel</value>
                  </smarttag>
                  <smarttag>
                    <name>Item Type</name>
                    <value>Solid</value>
                  </smarttag>
                </smarttags>
              </clashobject>
            </clashobjects>
          </clashresult>
          <clashresult name="Conflicto23" guid="17a790c9-1721-46f4-afba-49da6c83c119" href="HVAC vs Agua Purificada_files/cd000015.jpg" status="resolved" distance="-0.053">
            <description>Hard</description>
            <resultstatus>Resolved</resultstatus>
            <clashpoint>
              <pos3f x="4.364" y="-3.733" z="3.741"/>
            </clashpoint>
            <gridlocation>5d-Xd : S_Planta Baja</gridlocation>
            <createddate>
              <date year="2026" month="2" day="22" hour="10" minute="22" second="26"/>
            </createddate>
            <clashobjects>
              <clashobject>
                <objectattribute>
                  <name>Element ID</name>
                  <value>983092</value>
                </objectattribute>
                <layer>M_Planta Baja</layer>
                <smarttags>
                  <smarttag>
                    <name>Item Name</name>
                    <value>Rectangular Duct</value>
                  </smarttag>
                  <smarttag>
                    <name>Item Type</name>
                    <value>Solid</value>
                  </smarttag>
                </smarttags>
              </clashobject>
              <clashobject>
                <objectattribute>
                  <name>Element ID</name>
                  <value>3610594</value>
                </objectattribute>
                <layer>AP_Planta Baja</layer>
                <smarttags>
                  <smarttag>
                    <name>Item Name</name>
                    <value>Stainless Steel</value>
                  </smarttag>
                  <smarttag>
                    <name>Item Type</name>
                    <value>Solid</value>
                  </smarttag>
                </smarttags>
              </clashobject>
            </clashobjects>
          </clashresult>
        </clashresults>
      </clashtest>
    </clashtests>
  </batchtest>
</exchange>`;

export const SAMPLE_ARC_MEP_XML = `<?xml version="1.0" encoding="UTF-8" ?>
<exchange xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" units="m" filename="" filepath="">
  <batchtest name="ARC vs MEP" units="m">
    <clashtests>
      <clashtest name="ARC vs MEP" test-type="hard" status="active">
        <summary total="106" new="54" active="14" reviewed="10" approved="17" resolved="11" />
        <clashresults>
          <clashresult guid="01d1d8b8-8367-ed58-f672-62c64b90532f" name="Clash1" status="new" distance="-0.900" found-date="2025-05-14T10:38:19" assigned-to="Ing. Carlos Reyes" approved-by="Arch. M. Gomez">
            <clashpoint><pos3f x="15.200" y="-18.400" z="4.100"/></clashpoint>
            <gridlocation>Grid B-3 : Level 01</gridlocation>
            <item1 layer="A-WALL" guid="01d1d8b8-8367-ed58-f672-62c64b90532f">
              <path>
                <item name="Item GUID">01d1d8b8-8367-ed58-f672-62c64b90532f</item>
                <item name="File">_Navis new clash.nwd</item>
                <item name="File">_01_BIMcollab_Example_ARC.ifc</item>
                <item name="Geldropseweg 47">Geldropseweg 47</item>
                <item name="Kavelnummer">Kavel 2010</item>
                <item name="Building">Hybrid BIM building</item>
                <item name="Level">00 Begane grond</item>
                <item name="Element">Exterior Wall : Brick Cavity 300mm</item>
              </path>
            </item1>
            <item2 layer="M-DUCT" guid="094d4b74-612a-424a-b2dc-e77d0883cdcf">
              <path>
                <item name="Item GUID">094d4b74-612a-424a-b2dc-e77d0883cdcf</item>
                <item name="File">_Navis new clash.nwd</item>
                <item name="File">_03_BIMcollab_Example_MEP.ifc</item>
                <item name="Geldropseweg 47">Geldropseweg 47</item>
                <item name="Kavelnummer">Kavel 2010</item>
                <item name="Building">Hybrid BIM building</item>
                <item name="Level">00 Begane grond</item>
                <item name="Element">Supply Air Duct : 600x400 Galvanized</item>
              </path>
            </item2>
          </clashresult>
          <clashresult guid="1023696f-bf1f-4dfb-8c3c-510ad6fe75ba" name="Clash10" status="resolved" distance="-0.427" found-date="2025-05-14T10:38:19" approved-by="Arch. M. Gomez" approved-date="2025-05-18T14:10:00" assigned-to="BIM Lead">
            <clashpoint><pos3f x="22.100" y="-12.300" z="7.500"/></clashpoint>
            <gridlocation>Grid C-4 : Level 02</gridlocation>
            <item1 layer="A-SLAB" guid="01ea335c-e056-d249-80d0-951e769c79ef">
              <path>
                <item name="Item GUID">01ea335c-e056-d249-80d0-951e769c79ef</item>
                <item name="File">_01_BIMcollab_Example_ARC.ifc</item>
                <item name="Level">01 Eerste verdieping</item>
                <item name="Element">Floor : Concrete Slab 200mm</item>
              </path>
            </item1>
            <item2 layer="P-PIPE" guid="1023696f-bf1f-4dfb-8c3c-510ad6fe75ba">
              <path>
                <item name="Item GUID">1023696f-bf1f-4dfb-8c3c-510ad6fe75ba</item>
                <item name="File">_03_BIMcollab_Example_MEP.ifc</item>
                <item name="Element">Sanitary Pipe : PVC 110mm</item>
              </path>
            </item2>
          </clashresult>
          <clashresult guid="10aac279-b44f-4e8e-adfc-8caae7e6eb03" name="Clash100" status="new" distance="-0.105" found-date="2025-05-14T10:38:19">
            <clashpoint><pos3f x="8.400" y="-28.100" z="3.900"/></clashpoint>
            <gridlocation>Grid A-1 : Level 00</gridlocation>
            <item1 layer="A-DOOR" guid="044d6039-88f4-214a-aaaf-b4618e478546">
              <path>
                <item name="Item GUID">044d6039-88f4-214a-aaaf-b4618e478546</item>
                <item name="File">_01_BIMcollab_Example_ARC.ifc</item>
                <item name="Element">Single-Flush Door 900x2100</item>
              </path>
            </item1>
            <item2 layer="E-CABLE" guid="10aac279-b44f-4e8e-adfc-8caae7e6eb03">
              <path>
                <item name="Item GUID">10aac279-b44f-4e8e-adfc-8caae7e6eb03</item>
                <item name="File">_03_BIMcollab_Example_MEP.ifc</item>
                <item name="Element">Cable Tray : Ladder 300mm</item>
              </path>
            </item2>
          </clashresult>
          <clashresult guid="22a4b89c-9821-4f11-9a76-09231846bca1" name="Clash8" status="new" distance="-0.512" found-date="2025-05-14T10:38:19" assigned-to="HVAC Contractor">
            <clashpoint><pos3f x="18.600" y="-21.200" z="4.300"/></clashpoint>
            <gridlocation>Grid B-4 : Level 01</gridlocation>
            <item1 layer="A-WALL" guid="33c1d9a0-6211-477d-bb32-9012aefbc671">
              <path>
                <item name="Item GUID">33c1d9a0-6211-477d-bb32-9012aefbc671</item>
                <item name="File">_01_BIMcollab_Example_ARC.ifc</item>
                <item name="Element">Interior Partition : Drywall 120mm</item>
              </path>
            </item1>
            <item2 layer="M-DUCT" guid="55f3a09b-1823-4921-b389-bc88192801ef">
              <path>
                <item name="Item GUID">55f3a09b-1823-4921-b389-bc88192801ef</item>
                <item name="File">_03_BIMcollab_Example_MEP.ifc</item>
                <item name="Element">Return Air Duct : 800x500 Galvanized</item>
              </path>
            </item2>
          </clashresult>
          <clashresult guid="89123847-1928-4821-bcae-192837461928" name="Clash15" status="reviewed" distance="-0.180" found-date="2025-05-14T10:38:19" assigned-to="Coord. General">
            <clashpoint><pos3f x="27.400" y="-16.800" z="7.600"/></clashpoint>
            <gridlocation>Grid D-2 : Level 02</gridlocation>
            <item1 layer="A-COLUMN" guid="88a1b2c3-d4e5-4f67-8901-23456789abcd">
              <path>
                <item name="Item GUID">88a1b2c3-d4e5-4f67-8901-23456789abcd</item>
                <item name="File">_01_BIMcollab_Example_ARC.ifc</item>
                <item name="Element">Concrete Column : 450x450</item>
              </path>
            </item1>
            <item2 layer="M-PIPE" guid="99b2c3d4-e5f6-4012-9012-3456789abcde">
              <path>
                <item name="Item GUID">99b2c3d4-e5f6-4012-9012-3456789abcde</item>
                <item name="File">_03_BIMcollab_Example_MEP.ifc</item>
                <item name="Element">Chilled Water Pipe : Steel 150mm</item>
              </path>
            </item2>
          </clashresult>
          <clashresult guid="77112233-4455-6677-8899-aabbccddeeff" name="Clash22" status="approved" distance="-0.015" found-date="2025-05-14T10:38:19" approved-by="Arch. M. Gomez" approved-date="2025-05-19T09:30:00">
            <clashpoint><pos3f x="14.800" y="-8.900" z="3.700"/></clashpoint>
            <gridlocation>Grid A-3 : Level 00</gridlocation>
            <item1 layer="A-CEILING" guid="11223344-5566-7788-99aa-bbccddeeff00">
              <path>
                <item name="Item GUID">11223344-5566-7788-99aa-bbccddeeff00</item>
                <item name="File">_01_BIMcollab_Example_ARC.ifc</item>
                <item name="Element">Acoustic Ceiling Grid 600x600</item>
              </path>
            </item1>
            <item2 layer="E-LIGHT" guid="22334455-6677-8899-aabb-ccddeeff0011">
              <path>
                <item name="Item GUID">22334455-6677-8899-aabb-ccddeeff0011</item>
                <item name="File">_03_BIMcollab_Example_MEP.ifc</item>
                <item name="Element">Recessed LED Troffer 600x600</item>
              </path>
            </item2>
          </clashresult>
        </clashresults>
      </clashtest>
    </clashtests>
  </batchtest>
</exchange>`;
